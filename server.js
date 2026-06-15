/**
 * Amazon Proxy Server - Test Version
 * 
 * This server provides TWO endpoints:
 * 1. /proxy/* - Full reverse proxy (strips X-Frame-Options) - lets Amazon load in iframe
 * 2. /api/product - Extract product data only (JSON response)
 */

const express = require('express');
const { createProxyMiddleware } = require('http-proxy-middleware');
const cors = require('cors');
const axios = require('axios');

const app = express();
const PORT = process.env.PORT || 3000;

// Enable JSON parsing
app.use(express.json());

// Enable CORS for all origins (for testing - restrict in production)
app.use(cors({
    origin: '*',
    credentials: true
}));

// ============================================
// HEALTH CHECK
// ============================================
app.get('/', (req, res) => {
    res.send(`
        <h1>✅ Amazon Proxy Server Running</h1>
        <p>Available endpoints:</p>
        <ul>
            <li><a href="/test">/test</a> - Test page with iframe</li>
            <li><code>/proxy/*</code> - Full reverse proxy to Amazon</li>
            <li><code>/api/product?url=...</code> - Get product data as JSON</li>
            <li><code>/api/check-url?url=...</code> - Check if URL is product page</li>
        </ul>
    `);
});

// ============================================
// METHOD A: Check URL keyword (fast, no fetch)
// ============================================
app.get('/api/check-url', (req, res) => {
    const url = req.query.url;
    
    if (!url) {
        return res.status(400).json({ error: 'URL parameter required' });
    }
    
    // YOUR KEYWORDS - same as mobile app
    const productKeywords = ['/dp/', '/gp/product/', '/gp/aw/d/'];
    const isProductPage = productKeywords.some(keyword => url.includes(keyword));
    
    // Extract ASIN
    let asin = null;
    const dpMatch = url.match(/\/dp\/([A-Z0-9]{10})/);
    const gpMatch = url.match(/\/gp\/product\/([A-Z0-9]{10})/);
    if (dpMatch) asin = dpMatch[1];
    else if (gpMatch) asin = gpMatch[1];
    
    res.json({
        url: url,
        is_product_page: isProductPage,
        asin: asin,
        show_order_button: isProductPage
    });
});

// ============================================
// METHOD B: Extract product data (server-side fetch)
// ============================================
app.get('/api/product', async (req, res) => {
    const url = req.query.url;
    
    if (!url) {
        return res.status(400).json({ error: 'URL parameter required' });
    }
    
    // Check if it's a product page
    const productKeywords = ['/dp/', '/gp/product/', '/gp/aw/d/'];
    const isProductPage = productKeywords.some(keyword => url.includes(keyword));
    
    if (!isProductPage) {
        return res.json({
            success: false,
            is_product_page: false,
            message: 'Not a product page'
        });
    }
    
    try {
        const response = await axios.get(url, {
            headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
                'Accept-Language': 'en-IN,en;q=0.9',
                'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'
            },
            timeout: 15000
        });
        
        const html = response.data;
        
        // Extract product info with regex
        const titleMatch = html.match(/<span id="productTitle"[^>]*>([^<]+)<\/span>/);
        const priceMatch = html.match(/<span class="a-price-whole">([^<]+)</);
        const imageMatch = html.match(/"hiRes":"([^"]+)"/) || html.match(/id="landingImage"[^>]*src="([^"]+)"/);
        const ratingMatch = html.match(/<span class="a-icon-alt">([0-9.]+) out of/);
        
        // Extract ASIN
        const asinMatch = url.match(/\/dp\/([A-Z0-9]{10})/) || url.match(/\/gp\/product\/([A-Z0-9]{10})/);
        
        res.json({
            success: true,
            is_product_page: true,
            product: {
                asin: asinMatch ? asinMatch[1] : null,
                title: titleMatch ? titleMatch[1].trim() : 'Title not found',
                price: priceMatch ? '₹' + priceMatch[1].replace(/[.,]$/, '').trim() : 'Price not found',
                image: imageMatch ? imageMatch[1] : null,
                rating: ratingMatch ? ratingMatch[1] : null,
                url: url
            }
        });
        
    } catch (error) {
        console.error('Fetch error:', error.message);
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

// ============================================
// METHOD C: Full reverse proxy (tries to load Amazon in iframe)
// ============================================
const amazonProxy = createProxyMiddleware({
    target: 'https://www.amazon.in',
    changeOrigin: true,
    pathRewrite: {
        '^/proxy': ''  // Remove /proxy prefix
    },
    onProxyRes: function (proxyRes, req, res) {
        // CRITICAL: Strip headers that prevent iframe embedding
        delete proxyRes.headers['x-frame-options'];
        delete proxyRes.headers['content-security-policy'];
        delete proxyRes.headers['content-security-policy-report-only'];
        
        // Add CORS headers
        proxyRes.headers['access-control-allow-origin'] = '*';
        
        console.log('Proxied:', req.url, '→', proxyRes.statusCode);
    },
    onError: function(err, req, res) {
        console.error('Proxy error:', err.message);
        res.status(500).send('Proxy error: ' + err.message);
    }
});

app.use('/proxy', amazonProxy);

// ============================================
// TEST PAGE
// ============================================
app.get('/test', (req, res) => {
    res.sendFile(__dirname + '/test.html');
});

app.listen(PORT, () => {
    console.log(`
╔════════════════════════════════════════════════╗
║  🚀 Amazon Proxy Server Running                ║
║                                                ║
║  Port: ${PORT}                                     ║
║  Test: http://localhost:${PORT}/test              ║
║                                                ║
║  Endpoints:                                    ║
║  - /proxy/dp/B0BZCK1GQ5  (full proxy)          ║
║  - /api/product?url=...  (data extract)        ║
║  - /api/check-url?url=... (keyword check)      ║
╚════════════════════════════════════════════════╝
    `);
});
