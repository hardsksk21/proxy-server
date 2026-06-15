# 🚀 Amazon Proxy Test - Complete Deployment Guide

This sample lets you test **3 methods** for showing Amazon in SuperQi/Flutter Web:

1. **Direct iframe** (will fail - proves the problem)
2. **Reverse proxy** (bypasses X-Frame-Options - may partially work)
3. **Data extraction API** (always works - extracts product info)

---

## 📋 Prerequisites

- Node.js 18+ installed
- A Linux server OR Firebase account (Google account)
- Basic terminal/command line knowledge

---

## 🏠 Option A: Test Locally First (5 minutes)

Before deploying, test on your own computer.

### Step 1: Install Node.js

Download from https://nodejs.org/ (LTS version)

Verify: `node --version` should show v18+ 

### Step 2: Install & Run

```bash
cd method2-proxy-server
npm install
npm start
```

You'll see:
```
🚀 Amazon Proxy Server Running
Port: 3000
Test: http://localhost:3000/test
```

### Step 3: Test in Browser

Open: **http://localhost:3000/test**

You'll see a test page with 3 methods. Try each one.

---

## 🐧 Option B: Deploy to Linux Server (Recommended)

### Step 1: SSH Into Your Server

```bash
ssh user@your-server-ip
```

### Step 2: Install Node.js (Ubuntu/Debian)

```bash
curl -fsSL https://deb.nodesource.com/setup_18.x | sudo -E bash -
sudo apt-get install -y nodejs
node --version
```

### Step 3: Upload Files

From your local machine:

```bash
scp -r method2-proxy-server user@your-server-ip:/home/user/
```

Or use Git:

```bash
# On server
cd /home/user
git clone <your-repo-url>
cd method2-proxy-server
```

### Step 4: Install Dependencies

```bash
cd /home/user/method2-proxy-server
npm install
```

### Step 5: Run with PM2 (keeps it running forever)

```bash
sudo npm install -g pm2
pm2 start server.js --name amazon-proxy
pm2 save
pm2 startup   # Follow the instructions it prints
```

Check status:
```bash
pm2 status
pm2 logs amazon-proxy
```

### Step 6: Open Port 3000 in Firewall

```bash
sudo ufw allow 3000/tcp
sudo ufw reload
```

### Step 7: Test

Open browser: `http://your-server-ip:3000/test`

### Step 8: Add Domain + HTTPS (Required for SuperQi)

SuperQi likely requires HTTPS. Set up Nginx + Let's Encrypt:

```bash
# Install Nginx
sudo apt install nginx

# Create config
sudo nano /etc/nginx/sites-available/amazon-proxy
```

Paste this (replace `proxy.yourdomain.com`):

```nginx
server {
    listen 80;
    server_name proxy.yourdomain.com;

    location / {
        proxy_pass http://localhost:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_cache_bypass $http_upgrade;
    }
}
```

Enable and restart:

```bash
sudo ln -s /etc/nginx/sites-available/amazon-proxy /etc/nginx/sites-enabled/
sudo nginx -t
sudo systemctl restart nginx
```

Get free SSL certificate:

```bash
sudo apt install certbot python3-certbot-nginx
sudo certbot --nginx -d proxy.yourdomain.com
```

Point your DNS A record: `proxy.yourdomain.com` → your server IP

Now test: `https://proxy.yourdomain.com/test`

---

## 🔥 Option C: Deploy to Firebase (Easier)

**Note:** Firebase Functions have limitations with reverse proxy (Method 2 may not work perfectly). **Method 3 (API data extraction) works great on Firebase.**

### Step 1: Install Firebase Tools

```bash
npm install -g firebase-tools
firebase login
```

### Step 2: Initialize Firebase Functions

```bash
mkdir amazon-proxy-firebase
cd amazon-proxy-firebase
firebase init
```

Select:
- ✅ Functions
- ✅ Hosting
- Use existing project or create new
- JavaScript
- No to ESLint
- Yes to install dependencies

### Step 3: Replace `functions/index.js`

```javascript
const functions = require('firebase-functions');
const express = require('express');
const cors = require('cors');
const axios = require('axios');

const app = express();
app.use(cors({ origin: true }));
app.use(express.json());

// Keyword check endpoint
app.get('/check-url', (req, res) => {
    const url = req.query.url;
    if (!url) return res.status(400).json({ error: 'URL required' });
    
    const keywords = ['/dp/', '/gp/product/', '/gp/aw/d/'];
    const isProductPage = keywords.some(k => url.includes(k));
    
    const asinMatch = url.match(/\/dp\/([A-Z0-9]{10})/) || url.match(/\/gp\/product\/([A-Z0-9]{10})/);
    
    res.json({
        url,
        is_product_page: isProductPage,
        asin: asinMatch ? asinMatch[1] : null,
        show_order_button: isProductPage
    });
});

// Product data endpoint
app.get('/product', async (req, res) => {
    const url = req.query.url;
    if (!url) return res.status(400).json({ error: 'URL required' });
    
    const keywords = ['/dp/', '/gp/product/'];
    if (!keywords.some(k => url.includes(k))) {
        return res.json({ success: false, is_product_page: false });
    }
    
    try {
        const response = await axios.get(url, {
            headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
            },
            timeout: 15000
        });
        
        const html = response.data;
        const titleMatch = html.match(/<span id="productTitle"[^>]*>([^<]+)<\/span>/);
        const priceMatch = html.match(/<span class="a-price-whole">([^<]+)</);
        const imageMatch = html.match(/"hiRes":"([^"]+)"/) || html.match(/id="landingImage"[^>]*src="([^"]+)"/);
        const asinMatch = url.match(/\/dp\/([A-Z0-9]{10})/);
        
        res.json({
            success: true,
            is_product_page: true,
            product: {
                asin: asinMatch ? asinMatch[1] : null,
                title: titleMatch ? titleMatch[1].trim() : 'Unknown',
                price: priceMatch ? '₹' + priceMatch[1].trim() : 'N/A',
                image: imageMatch ? imageMatch[1] : null,
                url
            }
        });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

exports.api = functions.https.onRequest(app);
```

### Step 4: Install axios in functions

```bash
cd functions
npm install axios cors express
cd ..
```

### Step 5: Deploy

```bash
firebase deploy
```

You'll get URL like: `https://your-project.web.app/api/product?url=...`

### Step 6: Upload test.html to Hosting

Copy `test.html` from `method2-proxy-server` to `public/` folder.

Update the API_URL in test.html:
```javascript
const API_URL = 'https://your-project.web.app/api';
```

Deploy again:
```bash
firebase deploy --only hosting
```

Access: `https://your-project.web.app/test.html`

---

## 📱 Testing in SuperQi

Once deployed, you can test inside SuperQi:

1. **In SuperQi**, load your hosted URL:
   - Linux server: `https://proxy.yourdomain.com/test`
   - Firebase: `https://your-project.web.app/test.html`

2. **Test all 3 methods** and see which works:
   - Method 1 (direct iframe) → **Expected to fail**
   - Method 2 (proxy iframe) → **Test if SuperQi allows it**
   - Method 3 (API extraction) → **Should always work**

3. **Share results** with me and we'll build the production version.

---

## 🎯 What to Expect

| Method | Browser | SuperQi WebView | Flutter Web |
|--------|---------|----------------|-------------|
| 1. Direct iframe | ❌ Blocked | ❌ Blocked | ❌ Blocked |
| 2. Proxy iframe | ⚠️ Partial | ⚠️ Test it! | ⚠️ Partial |
| 3. API extraction | ✅ Works | ✅ Works | ✅ Works |

**Method 2** may work for basic product pages but will break on:
- Images from Amazon CDN
- Amazon's JavaScript (search, cart, login)
- AJAX-loaded content

**Method 3** is the most reliable for production.

---

## 🆘 Troubleshooting

**"Cannot GET /test"**
- Make sure you ran `npm install` and `npm start`
- Check port 3000 is open

**CORS errors**
- The proxy already has CORS enabled for all origins
- If still failing, check browser console

**Amazon returns 503 / captcha**
- Amazon detected the proxy
- Add delays, rotate User-Agents, or use residential proxy

**Firebase Functions timeout**
- Free tier has 60-second limit
- Upgrade to Blaze plan for production

---

## 🔒 Security Notes

Before production:
1. Restrict CORS to your domain only
2. Add rate limiting (`express-rate-limit`)
3. Add API key authentication
4. Monitor Amazon's response to avoid IP bans
5. Consider legal implications - Amazon's ToS prohibits scraping

---

## 📞 Next Steps

Test this on your server/Firebase, then test inside SuperQi WebView. 
Share the result of each method, and I'll help you build the final production solution.
