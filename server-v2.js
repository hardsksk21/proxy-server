/**
 * Amazon Proxy Server - V1 FINAL FIX
 * 
 * Fixes:
 * - Decompresses gzip/brotli before modifying HTML
 * - Injects script that rewrites all links to use /proxy prefix
 * - Navigation inside iframe now stays in proxy
 * - URL change detection + custom order button
 */

const express = require('express');
const { createProxyMiddleware } = require('http-proxy-middleware');
const cors = require('cors');
const axios = require('axios');
const zlib = require('zlib');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());
app.use(cors({ origin: '*', credentials: true }));

// ============================================
// HEALTH CHECK
// ============================================
app.get('/', (req, res) => {
    res.send(`
        <h1>✅ Amazon Proxy Running</h1>
        <ul>
            <li><a href="/test">/test</a> - Test page</li>
            <li><code>/proxy/*</code> - Reverse proxy</li>
            <li><code>/api/product?url=...</code> - Product data API</li>
        </ul>
    `);
});

// ============================================
// API: Check URL keyword
// ============================================
app.get('/api/check-url', (req, res) => {
    const url = req.query.url;
    if (!url) return res.status(400).json({ error: 'URL required' });
    
    const keywords = ['/dp/', '/gp/product/', '/gp/aw/d/'];
    const isProductPage = keywords.some(k => url.includes(k));
    
    let asin = null;
    const m = url.match(/\/dp\/([A-Z0-9]{10})/) || url.match(/\/gp\/product\/([A-Z0-9]{10})/);
    if (m) asin = m[1];
    
    res.json({ url, is_product_page: isProductPage, asin, show_order_button: isProductPage });
});

// ============================================
// API: Extract product data
// ============================================
app.get('/api/product', async (req, res) => {
    const url = req.query.url;
    if (!url) return res.status(400).json({ error: 'URL required' });
    
    const keywords = ['/dp/', '/gp/product/', '/gp/aw/d/'];
    if (!keywords.some(k => url.includes(k))) {
        return res.json({ success: false, is_product_page: false });
    }
    
    try {
        const response = await axios.get(url, {
            headers: {
                'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
                'Accept-Language': 'en-IN,en;q=0.9'
            },
            timeout: 15000
        });
        
        const html = response.data;
        const titleMatch = html.match(/<span id="productTitle"[^>]*>([^<]+)<\/span>/);
        const priceMatch = html.match(/<span class="a-price-whole">([^<]+)</);
        const imageMatch = html.match(/"hiRes":"([^"]+)"/) || html.match(/id="landingImage"[^>]*src="([^"]+)"/);
        const ratingMatch = html.match(/<span class="a-icon-alt">([0-9.]+) out of/);
        const asinMatch = url.match(/\/dp\/([A-Z0-9]{10})/) || url.match(/\/gp\/product\/([A-Z0-9]{10})/);
        
        res.json({
            success: true, is_product_page: true,
            product: {
                asin: asinMatch ? asinMatch[1] : null,
                title: titleMatch ? titleMatch[1].trim() : 'N/A',
                price: priceMatch ? '₹' + priceMatch[1].replace(/[.,]$/, '').trim() : 'N/A',
                image: imageMatch ? imageMatch[1] : null,
                rating: ratingMatch ? ratingMatch[1] : null,
                url
            }
        });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

// ============================================
// TEST PAGE (must come BEFORE proxy)
// ============================================
app.get('/test', (req, res) => {
    res.sendFile(__dirname + '/test.html');
});

// ============================================
// JS injected into every Amazon page
// Rewrites links + detects product pages
// ============================================
const INJECTED_SCRIPT = `
<script>
(function() {
    console.log('[Wasilbuy] Injected on:', window.location.pathname);
    
    const KEYWORDS = ['/dp/', '/gp/product/', '/gp/aw/d/'];
    
    // ============================================
    // STEP 1: Rewrite all <a> links to use /proxy prefix
    // ============================================
    function rewriteLinks() {
        const links = document.querySelectorAll('a[href]');
        links.forEach(link => {
            const href = link.getAttribute('href');
            if (!href || href.startsWith('#') || href.startsWith('javascript:')) return;
            if (href.startsWith('/proxy/')) return; // already rewritten
            
            // Handle absolute Amazon URLs
            if (href.includes('amazon.in') || href.includes('amazon.com')) {
                try {
                    const u = new URL(href);
                    link.setAttribute('href', '/proxy' + u.pathname + u.search);
                } catch(e) {}
            }
            // Handle relative URLs starting with /
            else if (href.startsWith('/')) {
                link.setAttribute('href', '/proxy' + href);
            }
        });
        
        // Also rewrite forms (search box etc.)
        const forms = document.querySelectorAll('form[action]');
        forms.forEach(form => {
            const action = form.getAttribute('action');
            if (!action || action.startsWith('/proxy/')) return;
            if (action.startsWith('/')) {
                form.setAttribute('action', '/proxy' + action);
            }
        });
    }
    
    // ============================================
    // STEP 2: Detect product pages and notify parent
    // ============================================
    function detectAndNotify() {
        const path = window.location.pathname.replace(/^\\/proxy/, '');
        const isProduct = KEYWORDS.some(k => path.includes(k));
        
        let asin = null;
        const m = path.match(/\\/dp\\/([A-Z0-9]{10})/) || path.match(/\\/gp\\/product\\/([A-Z0-9]{10})/);
        if (m) asin = m[1];
        
        // Send message to parent (test page or Flutter app)
        if (window.parent && window.parent !== window) {
            window.parent.postMessage({
                type: 'AMAZON_NAV',
                url: window.location.href,
                path: path,
                is_product: isProduct,
                asin: asin
            }, '*');
        }
        
        // Show custom order button on product pages
        if (isProduct && !document.getElementById('wb-order-btn')) {
            const btn = document.createElement('div');
            btn.id = 'wb-order-btn';
            btn.innerText = '🛒 Order via Wasilbuy';
            btn.style.cssText = 'position:fixed;bottom:20px;left:50%;transform:translateX(-50%);background:#ff9900;color:white;padding:16px 32px;border-radius:50px;font-size:16px;font-weight:bold;z-index:999999;cursor:pointer;box-shadow:0 4px 12px rgba(0,0,0,0.3);font-family:Arial,sans-serif;';
            btn.onclick = function() {
                if (window.parent && window.parent !== window) {
                    window.parent.postMessage({
                        type: 'WB_ORDER',
                        asin: asin,
                        url: window.location.href
                    }, '*');
                }
                alert('Order placed for: ' + asin);
            };
            if (document.body) document.body.appendChild(btn);
        }
    }
    
    // Run on DOM ready
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', function() {
            rewriteLinks();
            detectAndNotify();
        });
    } else {
        rewriteLinks();
        detectAndNotify();
    }
    
    // Re-rewrite links when page changes (Amazon uses dynamic content)
    setInterval(rewriteLinks, 2000);
})();
</script>
`;

// ============================================
// REVERSE PROXY (with decompression + injection)
// ============================================
const amazonProxy = createProxyMiddleware({
    target: 'https://www.amazon.in',
    changeOrigin: true,
    selfHandleResponse: true,
    pathRewrite: { '^/proxy': '' },
    
    onProxyReq: function(proxyReq, req, res) {
        // Force uncompressed response
        proxyReq.setHeader('accept-encoding', 'identity');
        proxyReq.setHeader('User-Agent', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36');
        proxyReq.setHeader('Accept-Language', 'en-IN,en;q=0.9');
        console.log('→', req.method, req.url);
    },
    
    onProxyRes: function(proxyRes, req, res) {
        const contentType = proxyRes.headers['content-type'] || '';
        const contentEncoding = proxyRes.headers['content-encoding'] || '';
        
        // Strip blocking headers
        delete proxyRes.headers['x-frame-options'];
        delete proxyRes.headers['content-security-policy'];
        delete proxyRes.headers['content-security-policy-report-only'];
        proxyRes.headers['access-control-allow-origin'] = '*';
        
        // Collect body
        const chunks = [];
        proxyRes.on('data', c => chunks.push(c));
        proxyRes.on('end', () => {
            let body = Buffer.concat(chunks);
            
            // Decompress if needed
            try {
                if (contentEncoding === 'gzip') body = zlib.gunzipSync(body);
                else if (contentEncoding === 'br') body = zlib.brotliDecompressSync(body);
                else if (contentEncoding === 'deflate') body = zlib.inflateSync(body);
            } catch (e) {
                console.error('Decompress failed:', e.message);
            }
            
            // Inject script into HTML responses only
            if (contentType.includes('text/html')) {
                let html = body.toString('utf-8');
                
                // Inject script before </body> or </html>
                if (html.includes('</body>')) {
                    html = html.replace('</body>', INJECTED_SCRIPT + '</body>');
                } else if (html.includes('</html>')) {
                    html = html.replace('</html>', INJECTED_SCRIPT + '</html>');
                } else {
                    html += INJECTED_SCRIPT;
                }
                
                body = Buffer.from(html, 'utf-8');
            }
            
            // Forward headers (without encoding/length since we modified)
            Object.keys(proxyRes.headers).forEach(key => {
                const k = key.toLowerCase();
                if (k !== 'content-encoding' && k !== 'content-length') {
                    res.setHeader(key, proxyRes.headers[key]);
                }
            });
            res.setHeader('content-length', body.length);
            res.statusCode = proxyRes.statusCode;
            res.end(body);
        });
        
        proxyRes.on('error', err => {
            if (!res.headersSent) res.status(500).send('Error: ' + err.message);
        });
    },
    
    onError: function(err, req, res) {
        console.error('Proxy error:', err.message);
        if (!res.headersSent) res.status(500).send('Proxy error: ' + err.message);
    }
});

app.use('/proxy', amazonProxy);

app.listen(PORT, () => {
    console.log(`
╔════════════════════════════════════════════════╗
║  🚀 Amazon Proxy V1 Final                      ║
║                                                ║
║  Test:  http://localhost:${PORT}/test             ║
║                                                ║
║  Now: Click any link inside iframe works!      ║
║       Product pages auto-show order button     ║
╚════════════════════════════════════════════════╝
    `);
});