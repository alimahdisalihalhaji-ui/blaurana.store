console.log("--- 1. Script Baslatildi (Script Started) ---");

const express = require('express');
const bodyParser = require('body-parser');
const session = require('express-session');
const multer = require('multer');
const path = require('path');
const sqlite3 = require('sqlite3').verbose();

console.log("--- 2. Moduller Yuklendi (Modules Loaded) ---");

const app = express();
const PORT = process.env.PORT || 3001; // Port 3001

// --- AYARLAR (SETTINGS) ---
app.set('view engine', 'ejs');
app.use(bodyParser.urlencoded({ extended: true }));
app.use(express.static('public'));
app.use(session({
    secret: 'gizli-anahtar-blaugrana',
    resave: false,
    saveUninitialized: true
}));

const storage = multer.diskStorage({
    destination: function (req, file, cb) { cb(null, './public/uploads/'); },
    filename: function (req, file, cb) { cb(null, 'img-' + Date.now() + path.extname(file.originalname)); }
});
const upload = multer({ storage: storage });

console.log("--- 3. Ayarlar Yapildi (Settings Done) ---");

// --- VERITABANI (DATABASE) ---
const db = new sqlite3.Database('./magaza.db', (err) => {
    if (err) {
        console.error("!!! Veritabani Hatasi (DB Error):", err.message);
    } else {
        console.log("--- 4. SQLite Baglandi (DB Connected) ---");
    }
});

db.serialize(() => {
    db.run(`CREATE TABLE IF NOT EXISTS urunler (id INTEGER PRIMARY KEY AUTOINCREMENT, ad TEXT, fiyat INTEGER, resim TEXT)`);
    db.run(`CREATE TABLE IF NOT EXISTS kullanicilar (id INTEGER PRIMARY KEY AUTOINCREMENT, ad TEXT, username TEXT UNIQUE, email TEXT, password TEXT)`);
    
    // Varsayilan Urunler
    db.get("SELECT count(*) as count FROM urunler", (err, row) => {
        if (!err && row.count == 0) {
            const stmt = db.prepare("INSERT INTO urunler (ad, fiyat, resim) VALUES (?, ?, ?)");
            stmt.run("FC Barcelona 2024 Forma", 1200, "https://shop.fcbarcelona.com/cdn/shop/files/24101M_1.jpg");
            stmt.run("Real Madrid 2024 Forma", 1250, "https://shop.realmadrid.com/cdn/shop/products/RMCFMZ0128-01_5667104e-e092-42e6-993d-4c3e86c0e5a6.jpg");
            stmt.finalize();
            console.log("-> Varsayilan urunler eklendi.");
        }
    });
});

// --- MIDDLEWARE ---
app.use((req, res, next) => {
    res.locals.isLoggedIn = req.session.isLoggedIn;
    res.locals.isAdmin = req.session.isAdmin;
    res.locals.user = req.session.user;
    if (!req.session.cart) req.session.cart = [];
    res.locals.cartCount = req.session.cart.length;
    next();
});

const adminRequired = (req, res, next) => {
    if (req.session.isLoggedIn && req.session.isAdmin) next();
    else res.redirect('/login');
};

const loginRequired = (req, res, next) => {
    if (req.session.isLoggedIn) next();
    else res.redirect('/login');
};

// --- ROTALAR (ROUTES) ---
app.get('/', (req, res) => {
    db.all("SELECT * FROM urunler", (err, rows) => {
        res.render('index', { urunler: rows || [] });
    });
});

app.get('/about', (req, res) => res.render('about'));

// SEPET (CART)
app.post('/cart/add/:id', (req, res) => {
    db.get("SELECT * FROM urunler WHERE id = ?", [req.params.id], (err, row) => {
        if (row) {
            if (!req.session.cart) req.session.cart = [];
            req.session.cart.push(row);
        }
        res.redirect('/cart');
    });
});

app.get('/cart', (req, res) => {
    let toplam = 0;
    if (req.session.cart) req.session.cart.forEach(i => toplam += parseFloat(i.fiyat));
    res.render('cart', { cart: req.session.cart, toplam: toplam });
});

app.get('/cart/delete/:index', (req, res) => {
    const idx = parseInt(req.params.index);
    if (req.session.cart && idx > -1) req.session.cart.splice(idx, 1);
    res.redirect('/cart');
});

app.get('/cart/checkout', loginRequired, (req, res) => {
    req.session.cart = [];
    res.render('success');
});

// LOGIN / REGISTER
app.get('/login', (req, res) => res.render('login', { error: null }));

// --- LOGIN (Giriş Yap) ---
app.post('/login', (req, res) => {
    const { username, password } = req.body;

    // 1. Check if Admin
    if (username === 'admin' && password === '123') {
        req.session.isLoggedIn = true; 
        req.session.isAdmin = true; 
        req.session.user = { ad: 'Admin', username: 'admin' };
        return res.redirect('/admin');
    }

    // 2. Check if Normal User
    db.get("SELECT * FROM kullanicilar WHERE username = ? AND password = ?", [username, password], (err, row) => {
        if (row) {
            req.session.isLoggedIn = true; 
            req.session.isAdmin = false; 
            req.session.user = row;
            
            // ✅ CHANGE IS HERE: Redirect to Home ('/') instead of Profile
            return res.redirect('/'); 
        }
        
        // Login Failed
        res.render('login', { error: "Hatali giris! (Invalid Credentials)" });
    });
});

app.get('/register', (req, res) => res.render('register', { error: null }));

app.post('/register', (req, res) => {
    const { ad, username, email, password } = req.body;
    db.get("SELECT * FROM kullanicilar WHERE username = ?", [username], (err, row) => {
        if (row) return res.render('register', { error: "Kullanici adi alindi." });
        db.run("INSERT INTO kullanicilar (ad, username, email, password) VALUES (?, ?, ?, ?)", [ad, username, email, password], (err) => {
            res.redirect('/login');
        });
    });
});

app.get('/logout', (req, res) => req.session.destroy(() => res.redirect('/')));

// PROFILE
app.get('/profile', loginRequired, (req, res) => {
    if (req.session.isAdmin) return res.render('profile', { user: req.session.user, isAdmin: true });
    db.get("SELECT * FROM kullanicilar WHERE id = ?", [req.session.user.id], (err, row) => {
        res.render('profile', { user: row || req.session.user, isAdmin: false });
    });
});

// --- ADMIN PANELİ (UPDATED) ---

// 1. List Products
app.get('/admin', adminRequired, (req, res) => {
    db.all("SELECT * FROM urunler", (err, rows) => res.render('admin', { urunler: rows || [] }));
});

// 2. Add Product
app.get('/add', adminRequired, (req, res) => res.render('add'));
app.post('/add', adminRequired, upload.single('resimDosyasi'), (req, res) => {
    const img = req.file ? '/uploads/' + req.file.filename : "https://via.placeholder.com/150";
    db.run("INSERT INTO urunler (ad, fiyat, resim) VALUES (?, ?, ?)", [req.body.ad, req.body.fiyat, img], () => res.redirect('/admin'));
});

// 3. EDIT PRODUCT (THIS WAS MISSING - NOW ADDED) ✅
app.get('/edit/:id', adminRequired, (req, res) => {
    const id = req.params.id;
    db.get("SELECT * FROM urunler WHERE id = ?", [id], (err, row) => {
        if (row) {
            res.render('edit', { urun: row });
        } else {
            res.send("Urun bulunamadi / Product not found");
        }
    });
});

app.post('/edit/:id', adminRequired, upload.single('resimDosyasi'), (req, res) => {
    const id = req.params.id;
    const { ad, fiyat } = req.body;

    // Check if a new image was uploaded
    if (req.file) {
        // Update WITH new image
        const yeniResim = '/uploads/' + req.file.filename;
        db.run("UPDATE urunler SET ad = ?, fiyat = ?, resim = ? WHERE id = ?", [ad, fiyat, yeniResim, id], (err) => {
            if(err) console.log(err);
            res.redirect('/admin');
        });
    } else {
        // Update WITHOUT changing image
        db.run("UPDATE urunler SET ad = ?, fiyat = ? WHERE id = ?", [ad, fiyat, id], (err) => {
            if(err) console.log(err);
            res.redirect('/admin');
        });
    }
});

// 4. Delete Product
app.get('/delete/:id', adminRequired, (req, res) => {
    db.run("DELETE FROM urunler WHERE id = ?", [req.params.id], () => res.redirect('/admin'));
});
// --- FIX FOR SEPET EKLE ---
app.post('/sepet/ekle', (req, res) => {
    // Because your form uses a hidden input, the ID is in req.body.id
    const id = req.body.id; 

    db.get("SELECT * FROM urunler WHERE id = ?", [id], (err, row) => {
        if (row) {
            if (!req.session.cart) req.session.cart = [];
            req.session.cart.push(row);
            console.log(`Added to cart: ${row.ad}`);
        }
        res.redirect('/cart'); // Redirect to cart page
    });
});
// --- SERVER START ---
console.log("--- 5. Server Baslatiliyor (Starting Server)... ---");
// --- 1. GÜNCELLEME (UPDATE) - Mesajlı ---
app.post('/profile/update', (req, res) => {
    if (!req.session.user) return res.redirect('/login');

    const { ad, email, password } = req.body;
    const userId = req.session.user.id;

    db.run("UPDATE kullanicilar SET ad = ?, email = ?, password = ? WHERE id = ?", 
    [ad, email, password, userId], (err) => {
        if (err) return res.send("<script>alert('Hata!'); history.back();</script>");

        // Session güncelle
        req.session.user.ad = ad;
        req.session.user.email = email;
        req.session.user.password = password;

      
        res.send(`
            <script>
                alert('Bilgileriniz başarıyla güncellendi! (Updated Successfully)');
                window.location.href = '/profile';
            </script>
        `);
    });
});

// --- 2. SİLME (DELETE) - Mesajlı ---
app.post('/profile/delete', (req, res) => {
    if (!req.session.user) return res.redirect('/login');

    const userId = req.session.user.id;

    db.run("DELETE FROM kullanicilar WHERE id = ?", [userId], (err) => {
        if (err) return res.send("<script>alert('Hata!'); history.back();</script>");

        req.session.destroy(() => {
            
            res.send(`
                <script>
                    alert('Hesabınız silindi. Güle güle! (Account Deleted)');
                    window.location.href = '/';
                </script>
            `);
        });
    });
});

app.listen(PORT, (err) => {
    if (err) {
        console.error("!!! SERVER BASLATILAMADI !!!", err);
    } else {
        console.log(`\n==================================================`);
        console.log(`✅  SUNUCU CALISIYOR! (SERVER RUNNING)`);
        console.log(`🌍  GIRIS LINKI:  http://localhost:${PORT}`);
        console.log(`==================================================\n`);
    }
});      