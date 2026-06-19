/**
 * Multi-Site Reverse Proxy with ScraperAPI integration
 *
 * For Amazon sites: ScraperAPI handles HTML requests (bypasses bot detection)
 * For other sites: direct http-proxy-middleware
 * For assets: direct axios (images/CSS/JS don't need bot bypass)
 *
 * ScraperAPI credits:
 *   render=false → 1 credit/request  (use for most pages)
 *   render=true  → 5 credits/request (use if still seeing bot pages)
 */

const express = require('express');
const { createProxyMiddleware } = require('http-proxy-middleware');
const cors = require('cors');
const axios = require('axios');
const zlib = require('zlib');

const app = express();
const PORT = process.env.PORT || 3000;

const SCRAPER_API_KEY = '67d481beb01165a6544fb450553e106d';
const RENDER_JS = false; // set true if still seeing "Continue shopping" bot page (costs 5x credits)

app.use(express.json());
app.use(cors({ origin: '*', credentials: true }));

// ============================================
// SITES CONFIGURATION
// ============================================
const SITES_CONFIG = {
    'amazon': {
        name: 'Amazon India',
        target: 'https://www.amazon.in',
        host: 'www.amazon.in',
        domain: 'amazon.in',
        useScraperApi: true,
        countryCode: 'in',
        product_keywords: ['/dp/', '/gp/product/', '/gp/aw/d/'],
        asin_pattern: /\/dp\/([A-Z0-9]{10})|\/gp\/product\/([A-Z0-9]{10})/,
        currency: '₹'
    },
    'amazon-us': {
        name: 'Amazon US',
        target: 'https://www.amazon.com',
        host: 'www.amazon.com',
        domain: 'amazon.com',
        useScraperApi: true,
        countryCode: 'us',
        renderMobile: true,    // mobile: render=true so ScraperAPI fills lazy content server-side
        product_keywords: ['/dp/', '/gp/product/'],
        asin_pattern: /\/dp\/([A-Z0-9]{10})|\/gp\/product\/([A-Z0-9]{10})/,
        currency: '$'
    },
    'amazonuae': {
        name: 'Amazon UAE Normal',
        target: 'https://www.amazon.ae',
        host: 'www.amazon.ae',
        domain: 'amazon.ae',
        useScraperApi: true,
        countryCode: 'in',
        product_keywords: ['/dp/', '/gp/product/', '/gp/aw/d/'],
        asin_pattern: /\/dp\/([A-Z0-9]{10})|\/gp\/product\/([A-Z0-9]{10})/,
        currency: '₹'
    },
    'amazonin': {
        name: 'Amazon India Normal',
        target: 'https://www.amazon.in',
        host: 'www.amazon.in',
        domain: 'amazon.in',
        useScraperApi: true,
        countryCode: 'in',
        product_keywords: ['/dp/', '/gp/product/', '/gp/aw/d/'],
        asin_pattern: /\/dp\/([A-Z0-9]{10})|\/gp\/product\/([A-Z0-9]{10})/,
        currency: '₹'
    },
    'amazon-us-new': {
        name: 'Amazon USA Normal',
        target: 'https://www.amazon.com',
        host: 'www.amazon.com',
        domain: 'amazon.com',
        useScraperApi: true,
        countryCode: 'us',
        renderMobile: true,    // mobile: render=true so ScraperAPI fills lazy content server-side
        product_keywords: ['/dp/', '/gp/product/'],
        asin_pattern: /\/dp\/([A-Z0-9]{10})|\/gp\/product\/([A-Z0-9]{10})/,
        currency: '$'
    },
    'ebay': {
        name: 'eBay',
        target: 'https://www.ebay.com',
        host: 'www.ebay.com',
        domain: 'ebay.com',
        useScraperApi: false,
        product_keywords: ['/itm/', '/p/'],
        asin_pattern: /\/itm\/(\d+)|\/p\/(\d+)/,
        currency: '$'
    },
    'flipkart': {
        name: 'Flipkart',
        target: 'https://www.flipkart.com',
        host: 'www.flipkart.com',
        domain: 'flipkart.com',
        useScraperApi: true,
        renderJs: false,
        stripScripts: true,    // Strip site JS — SSR HTML is complete, React re-hydrating causes error boundary
        countryCode: 'in',
        product_keywords: ['/p/'],
        asin_pattern: /\/p\/([a-z0-9]+)/i,
        currency: '₹'
    },
    'aliexpress': {
        name: 'AliExpress',
        target: 'https://www.aliexpress.com',
        host: 'www.aliexpress.com',
        domain: 'aliexpress.com',
        useScraperApi: true,
        product_keywords: ['/item/'],
        asin_pattern: /\/item\/(\d+)\.html/,
        currency: '$'
    },
    'walmart': {
        name: 'Walmart',
        target: 'https://www.walmart.com',
        host: 'www.walmart.com',
        domain: 'walmart.com',
        useScraperApi: true,
        product_keywords: ['/ip/'],
        asin_pattern: /\/ip\/(?:[^/]+\/)?(\d+)/,
        currency: '$'
    },
    // ---- ADD YOUR SITES BELOW (copy any block, change the 4-5 values) ----
    'nyx': {
        name: 'NYX Cosmetics',
        target: 'https://www.nyxcosmetics.com',
        host: 'www.nyxcosmetics.com',
        domain: 'nyxcosmetics.com',
        useScraperApi: true,   // No bot detection — direct proxy is fine
        product_keywords: ['/products/'],
        asin_pattern: /\/products\/([^/?#]+)/,
        currency: '$'
    },
    'newbalance': {
        name: 'New Balance',
        target: 'https://www.newbalance.com',
        host: 'www.newbalance.com',
        domain: 'newbalance.com',
        useScraperApi: true,   // No bot detection — direct proxy is fine
        product_keywords: ['/pd/'],
        asin_pattern: /\/pd\/([^/?#]+)/,
        currency: '$'
    },
    'nike': {
        name: 'Nike',
        target: 'https://www.nike.com',
        host: 'www.nike.com',
        domain: 'nike.com',
        useScraperApi: false,   // No bot detection — direct proxy is fine
        product_keywords: ['/pd/'],
        asin_pattern: /\/pd\/([^/?#]+)/,
        currency: '$'
    },
    'newegg': {
        name: 'New Egg',
        target: 'https://www.newegg.com',
        host: 'www.newegg.com',
        domain: 'newegg.com',
        useScraperApi: false,
        product_keywords: ['/ip/'],
        asin_pattern: /\/ip\/(?:[^/]+\/)?(\d+)/,
        currency: '$'
    },
    'adidas': {
        name: 'Adidas',
        target: 'https://www.adidas.com/us',
        host: 'www.adidas.com',
        domain: 'adidas.com',
        useScraperApi: false,
        product_keywords: ['/ip/'],
        asin_pattern: /\/ip\/(?:[^/]+\/)?(\d+)/,
        currency: '$'
    },
    'lv': {
        name: 'LV',
        target: 'https://us.louisvuitton.com',
        host: 'www.louisvuitton.com',
        domain: 'louisvuitton.com',
        useScraperApi: false,
        product_keywords: ['/ip/'],
        asin_pattern: /\/ip\/(?:[^/]+\/)?(\d+)/,
        currency: '$'
    },
    'gucci': {
        name: 'Gucci',
        target: 'https://www.gucci.com',
        host: 'www.gucci.com',
        domain: 'gucci.com',
        useScraperApi: false,
        product_keywords: ['/ip/'],
        asin_pattern: /\/ip\/(?:[^/]+\/)?(\d+)/,
        currency: '$'
    },
    'armani': {
        name: 'Armani',
        target: 'https://www.armani.com',
        host: 'www.armani.com',
        domain: 'armani.com',
        useScraperApi: false,
        product_keywords: ['/ip/'],
        asin_pattern: /\/ip\/(?:[^/]+\/)?(\d+)/,
        currency: '$'
    },
    'noon': {
        name: 'Noon',
        target: 'https://www.noon.com',
        host: 'www.noon.com',
        domain: 'noon.com',
        useScraperApi: true,
        product_keywords: ['/p/'],
        asin_pattern: /\/p\/([a-z0-9]+)/i,
        currency: '₹'
    },
    'bathbody': {
        name: 'Noon',
        target: 'https://www.bathandbodyworks.com',
        host: 'www.bathandbodyworks.com',
        domain: 'bathandbodyworks.com',
        useScraperApi: false,
        product_keywords: ['/p/'],
        asin_pattern: /\/p\/([a-z0-9]+)/i,
        currency: '₹'
    }
};

// Amazon CDN subdomains → proxy route keys
const AMAZON_CDN = {
    'images':     'images-na.ssl-images-amazon.com',
    'media':      'm.media-amazon.com',
    'fls':        'fls-na.amazon.com',
    'completion': 'completion.amazon.com',
    'aax':        'aax-us-iad.amazon.com'
};

// ============================================
// SESSION MANAGEMENT (per site per browser)
// Each site gets its own session so ScraperAPI
// assigns the right country's residential IP.
// amazon → wb_s_amazon (Indian IP)
// amazon-us → wb_s_amazon_us (US IP)
// ============================================
function getSession(req, res, siteKey) {
    const name = 'wb_s_' + siteKey.replace(/-/g, '_');
    const cookieStr = req.headers.cookie || '';
    const match = cookieStr.match(new RegExp(name + '=(\\d+)'));
    if (match) return match[1];
    const id = (Math.floor(Math.random() * 8000) + 1000).toString();
    res.setHeader('Set-Cookie', `${name}=${id}; Path=/; Max-Age=3600; SameSite=Lax`);
    return id;
}

// ============================================
// SCRAPERAPI FETCH WITH RETRY
// 500 errors are often transient — retry up to
// 2 times with a short backoff before giving up.
// ============================================
async function scraperApiFetch(params, headers) {
    let lastErr;
    for (let attempt = 0; attempt < 3; attempt++) {
        if (attempt > 0) await new Promise(r => setTimeout(r, 1500 * attempt));
        try {
            return await axios.get('http://api.scraperapi.com', {
                params,
                responseType: 'arraybuffer',
                timeout: 90000,
                headers
            });
        } catch (err) {
            lastErr = err;
            const status = err.response ? err.response.status : 0;
            if (status < 500) break; // 4xx or network error — don't retry
            console.log(`[scraperapi] attempt ${attempt + 1} failed (${status}), retrying...`);
        }
    }
    throw lastErr;
}

// ============================================
// URL REWRITING
// Replaces Amazon/CDN absolute URLs with
// local proxy paths so assets load correctly.
// ============================================
function rewriteContent(text, siteKey, siteConfig) {
    const domainEsc = siteConfig.domain.replace('.', '\\.');

    // Rewrite main domain
    text = text.replace(
        new RegExp(`https?://(?:www\\.)?${domainEsc}`, 'g'),
        `/proxy/${siteKey}`
    );

    // Rewrite CDN subdomains (Amazon-specific)
    Object.entries(AMAZON_CDN).forEach(([key, cdnHost]) => {
        const hostEsc = cdnHost.replace(/\./g, '\\.');
        text = text.replace(
            new RegExp(`https?://${hostEsc}`, 'g'),
            `/proxy-cdn/${key}`
        );
    });

    return text;
}

// ============================================
// INJECTED SCRIPT
// - Intercepts fetch / XHR so AJAX stays in proxy
// - Rewrites <a> links
// - Sends PROXY_NAV to parent frame
// ============================================
function buildInjectedScript(siteKey, siteConfig) {
    return `
<script>
(function() {
    const SITE_KEY = '${siteKey}';
    const SITE_NAME = '${siteConfig.name}';
    const PROXY = '/proxy/${siteKey}';
    const DOMAIN = '${siteConfig.domain}';
    const KEYWORDS = ${JSON.stringify(siteConfig.product_keywords)};
    const ASIN_RE = ${siteConfig.asin_pattern};

    // --- fetch override ---
    const _fetch = window.fetch;
    window.fetch = function(url, opts) {
        if (typeof url === 'string') url = proxyUrl(url);
        return _fetch.call(this, url, opts);
    };

    // --- XHR override ---
    const _open = XMLHttpRequest.prototype.open;
    XMLHttpRequest.prototype.open = function(m, url, ...rest) {
        if (typeof url === 'string') url = proxyUrl(url);
        return _open.call(this, m, url, ...rest);
    };

    function proxyUrl(url) {
        try {
            if (url.includes(DOMAIN)) {
                const u = new URL(url);
                return PROXY + u.pathname + u.search;
            }
            if (url.startsWith('/') && !url.startsWith('/proxy')) {
                return PROXY + url;
            }
        } catch(e) {}
        return url;
    }

    function rewriteLinks() {
        document.querySelectorAll('a[href]').forEach(function(link) {
            const href = link.getAttribute('href');
            if (!href || href.startsWith('#') || href.startsWith('javascript:') || href.startsWith('/proxy')) return;
            try {
                if (href.startsWith('http')) {
                    const u = new URL(href);
                    if (u.hostname.includes(DOMAIN)) {
                        link.setAttribute('href', PROXY + u.pathname + u.search);
                    }
                } else if (href.startsWith('/')) {
                    link.setAttribute('href', PROXY + href);
                }
            } catch(e) {}
            // Prevent new tab — keep navigation inside iframe
            if (link.getAttribute('target') === '_blank') {
                link.setAttribute('target', '_self');
            }
        });

        document.querySelectorAll('form[action]').forEach(function(form) {
            const action = form.getAttribute('action');
            if (!action || action.startsWith('/proxy')) return;
            if (action.startsWith('/')) form.setAttribute('action', PROXY + action);
        });
    }

    // Capture-phase click handler: rewrite link URL NOW before browser follows it.
    // rewriteLinks() runs every 2s but Amazon adds links faster on mobile —
    // catching at click time prevents "Cannot GET /dp/..." escapes.
    document.addEventListener('click', function(e) {
        const link = e.target.closest('a[href]');
        if (!link) return;
        const href = link.getAttribute('href');
        if (!href || href.startsWith('#') || href.startsWith('javascript:')) return;

        // Rewrite if not already proxied
        if (!href.startsWith('/proxy') && !href.includes('/proxy-generic')) {
            try {
                let proxyHref;
                if (href.startsWith('http')) {
                    const u = new URL(href);
                    if (u.hostname.includes(DOMAIN)) {
                        proxyHref = PROXY + u.pathname + u.search;
                    }
                } else if (href.startsWith('/')) {
                    proxyHref = PROXY + href;
                }
                if (proxyHref) {
                    e.preventDefault();
                    link.setAttribute('href', proxyHref);
                    window.location.href = proxyHref;
                }
            } catch(ex) {}
        }

        if (window.parent !== window) {
            window.parent.postMessage({ type: 'LINK_CLICK', site_name: SITE_NAME }, '*');
        }
    }, true);

    function notifyParent() {
        let path = window.location.pathname;
        const prefix = '/proxy/' + SITE_KEY;
        if (path.startsWith(prefix)) path = path.substring(prefix.length) || '/';

        const isProduct = KEYWORDS.some(function(k){ return path.includes(k); });
        let productId = null;
        if (isProduct) {
            const m = path.match(ASIN_RE);
            if (m) productId = m[1] || m[2] || null;
        }

        if (window.parent && window.parent !== window) {
            window.parent.postMessage({
                type: 'PROXY_NAV',
                site: SITE_KEY,
                site_name: SITE_NAME,
                path: path,
                is_product: isProduct,
                product_id: productId,
                url: window.location.href
            }, '*');
        }

        if (isProduct && productId && !document.getElementById('wb-order-btn')) {
            const btn = document.createElement('div');
            btn.id = 'wb-order-btn';
            btn.innerHTML = '&#x1F6D2; Order via Wasilbuy';
            btn.style.cssText = 'position:fixed;bottom:20px;left:50%;transform:translateX(-50%);background:#ff9900;color:white;padding:14px 28px;border-radius:50px;font-weight:bold;z-index:999999;cursor:pointer;box-shadow:0 4px 12px rgba(0,0,0,0.3);font-family:Arial;font-size:15px;';
            btn.onclick = function() {
                if (window.parent !== window) {
                    window.parent.postMessage({ type: 'WB_ORDER', site: SITE_KEY, product_id: productId, url: window.location.href }, '*');
                }
            };
            if (document.body) document.body.appendChild(btn);
        }
    }

    // Auto-dismiss login/cookie popups (Flipkart, etc.)
    function dismissModals() {
        // Escape key — works for most modal dialogs
        document.dispatchEvent(new KeyboardEvent('keydown', {key:'Escape', code:'Escape', keyCode:27, bubbles:true}));
        // Common close button patterns
        var selectors = [
            '[aria-label="close"]', '[aria-label="Close"]',
            '[data-qa="modal-close"]', '[data-testid="modal-close"]',
            'button._2KpZ6l', 'button._3bK3tg',  // Flipkart modal close
            '.modal-close', '.popup-close', '.dialog-close'
        ];
        for (var i = 0; i < selectors.length; i++) {
            var btn = document.querySelector(selectors[i]);
            if (btn) { btn.click(); break; }
        }
    }
    setTimeout(dismissModals, 1500);
    setTimeout(dismissModals, 3000); // retry once in case modal loads late

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', function() { rewriteLinks(); notifyParent(); });
    } else {
        rewriteLinks();
        notifyParent();
    }

    setInterval(rewriteLinks, 2000);
})();
</script>`;
}

// ============================================
// PROCESS PROXY RESPONSE BODY
// ============================================
function processBody(body, contentType, siteKey, siteConfig) {
    if (contentType.includes('text/html')) {
        let html = body.toString('utf-8');

        // Strip all site scripts before injecting ours.
        // Used for SSR-heavy SPAs (Flipkart) where React re-hydrating in browser
        // causes error boundaries — the SSR HTML already has full content.
        if (siteConfig.stripScripts) {
            html = html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
        }

        html = rewriteContent(html, siteKey, siteConfig);

        // Ensure viewport meta exists so mobile browsers render correctly
        if (!html.includes('name="viewport"')) {
            const viewportTag = '<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=5">';
            if (html.includes('<head>'))       html = html.replace('<head>', '<head>' + viewportTag);
            else if (html.includes('<HEAD>'))  html = html.replace('<HEAD>', '<HEAD>' + viewportTag);
            else                               html = viewportTag + html;
        }

        const script = buildInjectedScript(siteKey, siteConfig);
        if (html.includes('</body>')) html = html.replace('</body>', script + '</body>');
        else if (html.includes('</html>')) html = html.replace('</html>', script + '</html>');
        else html += script;
        return Buffer.from(html, 'utf-8');
    }

    if (contentType.includes('javascript') || contentType.includes('css') || contentType.includes('json')) {
        let text = body.toString('utf-8');
        text = rewriteContent(text, siteKey, siteConfig);
        return Buffer.from(text, 'utf-8');
    }

    return body;
}

// ============================================
// SCRAPERAPI HANDLER (Amazon sites)
// HTML pages → ScraperAPI (bot bypass)
// All other requests → direct axios
// ============================================
function createScraperHandler(siteKey, siteConfig) {
    return async function(req, res) {
        const path = req.url || '/';
        const targetUrl = `https://${siteConfig.host}${path}`;
        const acceptHeader  = req.headers['accept'] || '';
        const secFetchMode  = req.headers['sec-fetch-mode'] || '';
        const secFetchDest  = req.headers['sec-fetch-dest'] || '';

        // Only use ScraperAPI for real HTML page loads (user navigation).
        // Background AJAX/fetch/XHR calls from the page's own JS must go direct —
        // they are NOT HTML pages and each ScraperAPI call costs 1 credit.
        // sec-fetch-mode: 'navigate' = browser loading a URL (link click, iframe src)
        // sec-fetch-mode: 'cors'/'same-origin'/'' = background fetch/XHR from JS
        const isHtml = secFetchMode === 'navigate' || secFetchDest === 'document'
            || (!secFetchMode && acceptHeader.includes('text/html') && !acceptHeader.includes('application/json'));

        // Detect mobile from client User-Agent so sites serve mobile HTML
        const clientUA = req.headers['user-agent'] || '';
        const isMobile = /Mobile|Android|iPhone|iPad|iPod/i.test(clientUA);
        const mobileUA = 'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36';
        const desktopUA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
        const forwardUA = isMobile ? mobileUA : desktopUA;
        const clientLang = req.headers['accept-language'] || 'en-US,en;q=0.9';

        try {
            let axiosRes;

            if (isHtml) {
                const sessionId = getSession(req, res, siteKey);
                console.log(`[${siteKey}] ScraperAPI → ${targetUrl} (session=${sessionId}, mobile=${isMobile})`);

                // renderMobile: use render=true for mobile users of this site
                // (ScraperAPI fills lazy/DRAM content server-side → no gray placeholders)
                const useRender = RENDER_JS || siteConfig.renderJs || (isMobile && siteConfig.renderMobile);
                axiosRes = await scraperApiFetch({
                    api_key: SCRAPER_API_KEY,
                    url: targetUrl,
                    render: useRender ? 'true' : 'false',
                    session_number: sessionId,
                    country_code: siteConfig.countryCode || 'us',
                    device_type: isMobile ? 'mobile' : 'desktop',
                    keep_headers: 'true'
                }, {
                    'User-Agent': forwardUA,
                    'Accept-Language': clientLang
                });
            } else {
                // Direct asset (AJAX/XHR from page JS) — forward the real HTTP method
                const method = req.method.toUpperCase();
                axiosRes = await axios({
                    method,
                    url: targetUrl,
                    responseType: 'arraybuffer',
                    timeout: 20000,
                    headers: {
                        'User-Agent': forwardUA,
                        'Referer': `https://${siteConfig.host}/`,
                        'Accept': req.headers['accept'] || '*/*',
                        'Accept-Encoding': 'identity',
                        'Accept-Language': clientLang,
                        ...(req.headers['content-type'] ? { 'Content-Type': req.headers['content-type'] } : {})
                    },
                    data: ['POST', 'PUT', 'PATCH'].includes(method) ? req.body : undefined
                });
            }

            let body = Buffer.from(axiosRes.data);
            const contentType = (axiosRes.headers['content-type'] || 'text/html').split(';')[0].trim();
            const fullContentType = axiosRes.headers['content-type'] || 'text/html';

            body = processBody(body, contentType, siteKey, siteConfig);

            // Forward safe headers
            const skipHeaders = new Set(['content-encoding', 'content-length', 'transfer-encoding',
                'x-frame-options', 'content-security-policy', 'content-security-policy-report-only',
                'strict-transport-security', 'set-cookie']);

            Object.entries(axiosRes.headers).forEach(([k, v]) => {
                if (!skipHeaders.has(k.toLowerCase())) {
                    try { res.setHeader(k, v); } catch(e) {}
                }
            });

            // Rewrite Set-Cookie: strip domain so cookies work on localhost
            const setCookie = axiosRes.headers['set-cookie'];
            if (setCookie) {
                const rewritten = (Array.isArray(setCookie) ? setCookie : [setCookie]).map(c =>
                    c.replace(/;\s*domain=[^;]+/gi, '')
                     .replace(/;\s*secure/gi, '')
                     .replace(/;\s*samesite=[^;]+/gi, '; SameSite=Lax')
                );
                res.setHeader('Set-Cookie', rewritten);
            }

            res.setHeader('Access-Control-Allow-Origin', '*');
            res.setHeader('Content-Type', fullContentType);
            res.setHeader('Content-Length', body.length);
            res.status(axiosRes.status || 200).end(body);

        } catch (err) {
            // Only log HTML page errors — asset 404/405 from telemetry endpoints is expected noise
            if (isHtml) {
                console.error(`[${siteKey}] Error:`, err.message);
            }
            if (!res.headersSent) {
                const status = err.response ? err.response.status : 502;
                res.status(status).end();
            }
        }
    };
}

// ============================================
// DIRECT PROXY HANDLER (non-Amazon sites)
// ============================================
function onProxyReq(proxyReq, req) {
    proxyReq.setHeader('accept-encoding', 'identity');
    const clientUA = req.headers['user-agent'] || '';
    const isMobile = /Mobile|Android|iPhone|iPad|iPod/i.test(clientUA);
    const ua = isMobile
        ? 'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36'
        : 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
    proxyReq.setHeader('User-Agent', ua);
    proxyReq.setHeader('Accept-Language', req.headers['accept-language'] || 'en-US,en;q=0.9');
}

function makeDirectProxyHandler(siteKey, siteConfig) {
    return createProxyMiddleware({
        target: siteConfig.target,
        changeOrigin: true,
        selfHandleResponse: true,
        pathRewrite: { [`^/proxy/${siteKey}`]: '' },
        onProxyReq,
        onProxyRes(proxyRes, req, res) {
            const contentType = proxyRes.headers['content-type'] || '';
            const contentEncoding = proxyRes.headers['content-encoding'] || '';

            delete proxyRes.headers['x-frame-options'];
            delete proxyRes.headers['content-security-policy'];
            delete proxyRes.headers['content-security-policy-report-only'];
            proxyRes.headers['access-control-allow-origin'] = '*';

            const chunks = [];
            proxyRes.on('data', c => chunks.push(c));
            proxyRes.on('end', () => {
                let body = Buffer.concat(chunks);
                try {
                    if (contentEncoding === 'gzip') body = zlib.gunzipSync(body);
                    else if (contentEncoding === 'br') body = zlib.brotliDecompressSync(body);
                    else if (contentEncoding === 'deflate') body = zlib.inflateSync(body);
                } catch(e) { console.error('Decompress error:', e.message); }

                body = processBody(body, contentType, siteKey, siteConfig);

                Object.keys(proxyRes.headers).forEach(key => {
                    const k = key.toLowerCase();
                    if (k !== 'content-encoding' && k !== 'content-length') {
                        try { res.setHeader(key, proxyRes.headers[key]); } catch(e) {}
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
        onError(err, req, res) {
            if (!res.headersSent) res.status(500).send('Proxy error: ' + err.message);
        }
    });
}

// ============================================
// GENERIC PROXY — any website URL
// GET /proxy-generic?url=https://example.com/path
//
// Strategy:
//   1. Fetch HTML via ScraperAPI (strips X-Frame-Options)
//   2. Inject <base href="origin"> so images/CSS/JS load
//      directly from the real site (no asset proxying needed)
//   3. JS rewrites <a href> to absolute proxy URLs so that
//      link clicks stay inside the proxy (base tag won't break them)
// ============================================
app.use('/proxy-generic', async (req, res) => {
    const targetUrl = req.query.url ? decodeURIComponent(req.query.url) : null;
    if (!targetUrl) return res.status(400).send('url param required');

    let parsed;
    try { parsed = new URL(targetUrl); } catch(e) { return res.status(400).send('Invalid URL'); }

    const host   = parsed.hostname;
    const origin = parsed.origin;

    try {
        console.log(`[generic] → ${targetUrl}`);
        const axiosRes = await axios.get('http://api.scraperapi.com', {
            params: { api_key: SCRAPER_API_KEY, url: targetUrl, render: RENDER_JS ? 'true' : 'false' },
            responseType: 'arraybuffer',
            timeout: 60000
        });

        let body = Buffer.from(axiosRes.data);
        const contentType = axiosRes.headers['content-type'] || 'text/html';

        if (contentType.includes('text/html')) {
            let html = body.toString('utf-8');

            // Inject <base> so relative asset URLs (images, CSS, JS) resolve to origin.
            // This means assets load directly from the real site — no proxy needed for them.
            const baseTag = `<base href="${origin}/">`;
            if (!html.includes('<base ') && !html.includes('<base>')) {
                if (html.includes('<head>'))      html = html.replace('<head>', '<head>' + baseTag);
                else if (html.includes('<HEAD>')) html = html.replace('<HEAD>', '<HEAD>' + baseTag);
                else                              html = baseTag + html;
            }

            // Script rewrites <a> links with ABSOLUTE proxy URLs so the <base> tag
            // doesn't interfere. new URL(href, ORIGIN) resolves any relative href
            // to a full absolute URL before we route it through /proxy-generic.
            const script = `<script>
(function(){
    var ORIGIN = '${origin}';
    var HOST = '${host}';
    var PROXY_BASE = window.location.origin + '/proxy-generic?url=';

    function fixLinks(){
        document.querySelectorAll('a[href]').forEach(function(a){
            var href = a.getAttribute('href');
            if(!href || href.startsWith('#') || href.startsWith('javascript:') || href.includes('/proxy-generic')) return;
            try {
                var abs = new URL(href, ORIGIN).href;
                if(abs.includes(HOST)){
                    // Same-site link → route through proxy using absolute URL
                    a.setAttribute('href', PROXY_BASE + encodeURIComponent(abs));
                }
                if(a.getAttribute('target') === '_blank') a.setAttribute('target', '_self');
            } catch(e){}
        });
        document.querySelectorAll('form[action]').forEach(function(form){
            var action = form.getAttribute('action');
            if(!action || action.includes('/proxy-generic')) return;
            try {
                var abs = new URL(action, ORIGIN).href;
                if(abs.includes(HOST)) form.setAttribute('action', PROXY_BASE + encodeURIComponent(abs));
            } catch(e){}
        });
    }

    document.addEventListener('click', function(e){
        var link = e.target.closest('a[href]');
        if(!link) return;
        var href = link.getAttribute('href');
        if(!href || href.startsWith('#') || href.startsWith('javascript:')) return;
        if(window.parent !== window) window.parent.postMessage({type:'LINK_CLICK', site_name:HOST}, '*');
    }, true);

    if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', fixLinks);
    else fixLinks();
    setInterval(fixLinks, 2000);

    if(window.parent !== window){
        window.parent.postMessage({type:'PROXY_NAV', site:'generic', site_name:HOST,
            path:window.location.pathname, is_product:false, url:window.location.href}, '*');
    }
})();
<\/script>`;

            if (html.includes('</body>')) html = html.replace('</body>', script + '</body>');
            else if (html.includes('</html>')) html = html.replace('</html>', script + '</html>');
            else html += script;
            body = Buffer.from(html);
        }

        const skip = new Set(['content-encoding','content-length','transfer-encoding',
            'x-frame-options','content-security-policy','content-security-policy-report-only']);
        Object.entries(axiosRes.headers).forEach(([k, v]) => {
            if (!skip.has(k.toLowerCase())) try { res.setHeader(k, v); } catch(e) {}
        });
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader('Content-Type', contentType);
        res.setHeader('Content-Length', body.length);
        res.status(axiosRes.status || 200).end(body);

    } catch(err) {
        console.error('[generic] Error:', err.message);
        if (!res.headersSent) res.status(500).send('Proxy error: ' + err.message);
    }
});

// ============================================
// CDN PROXY ROUTES (Amazon image/asset CDNs)
// ============================================
Object.entries(AMAZON_CDN).forEach(([key, cdnHost]) => {
    app.use(`/proxy-cdn/${key}`, createProxyMiddleware({
        target: `https://${cdnHost}`,
        changeOrigin: true,
        pathRewrite: { [`^/proxy-cdn/${key}`]: '' },
        onProxyReq,
        onProxyRes(proxyRes, req, res) {
            delete proxyRes.headers['x-frame-options'];
            proxyRes.headers['access-control-allow-origin'] = '*';
        },
        onError(err, req, res) {
            if (!res.headersSent) res.status(502).send('CDN error: ' + err.message);
        }
    }));
});

// ============================================
// MAIN SITE PROXY ROUTES
// ============================================
Object.entries(SITES_CONFIG).forEach(([siteKey, siteConfig]) => {
    if (siteConfig.useScraperApi) {
        app.use(`/proxy/${siteKey}`, createScraperHandler(siteKey, siteConfig));
    } else {
        app.use(`/proxy/${siteKey}`, makeDirectProxyHandler(siteKey, siteConfig));
    }
});

// ============================================
// API ENDPOINTS
// ============================================
app.get('/api/sites', (req, res) => {
    const sites = Object.entries(SITES_CONFIG).map(([key, cfg]) => ({
        key, name: cfg.name, target: cfg.target,
        proxy_url: `/proxy/${key}/`,
        embed_url: `/embed?site=${key}`,
        keywords: cfg.product_keywords,
        via_scraper: cfg.useScraperApi
    }));
    res.json({ sites });
});

app.get('/api/check-url', (req, res) => {
    const url = req.query.url;
    if (!url) return res.status(400).json({ error: 'URL required' });
    for (const [key, config] of Object.entries(SITES_CONFIG)) {
        if (url.includes(config.domain)) {
            const isProduct = config.product_keywords.some(k => url.includes(k));
            const match = url.match(config.asin_pattern);
            return res.json({
                url, site: { key, name: config.name },
                is_product_page: isProduct,
                product_id: match ? (match[1] || match[2]) : null
            });
        }
    }
    res.json({ url, is_product_page: false, message: 'Site not configured' });
});

// ============================================
// EMBED PAGE (for Flutter)
// ============================================
app.get('/embed', (req, res) => {
    const siteKey = req.query.site || 'amazon';
    const initialPath = req.query.path || '/';
    if (!SITES_CONFIG[siteKey]) return res.status(404).send('Site not configured: ' + siteKey);
    const cfg = SITES_CONFIG[siteKey];
    res.send(`<!DOCTYPE html><html lang="en"><head>
<meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${cfg.name} - Wasilbuy</title>
<style>*{box-sizing:border-box;margin:0;padding:0}html,body{height:100%;overflow:hidden}
#frame{width:100%;height:100vh;border:none;display:block}
#status{position:fixed;top:0;left:0;right:0;background:rgba(35,47,62,0.9);color:white;padding:6px 12px;font-size:11px;z-index:9999;font-family:monospace}</style>
</head><body>
<div id="status">Loading ${cfg.name}...</div>
<iframe id="frame" src="/proxy/${siteKey}${initialPath}"></iframe>
<script>
const statusEl = document.getElementById('status');
window.addEventListener('message', function(e) {
    const d = e.data;
    if (!d || d.type !== 'PROXY_NAV') return;
    statusEl.textContent = d.path + (d.is_product ? ' | PRODUCT: ' + d.product_id : '');
    statusEl.style.background = d.is_product ? 'rgba(76,175,80,0.95)' : 'rgba(35,47,62,0.9)';
    if (window.parent !== window) window.parent.postMessage({type:'WASILBUY_NAV',site:'${siteKey}',...d},'*');
});
</script></body></html>`);
});

// ============================================
// TEST PAGE
// ============================================
app.get('/test', (req, res) => res.sendFile(__dirname + '/test.html'));

// ============================================
// CATCH-ALL: redirect escaped site URLs back
// through the correct proxy route.
// Happens when JS adds a link faster than our
// rewriteLinks() interval can catch it.
// e.g. GET /dp/B0ABC → 302 /proxy/amazon-us/dp/B0ABC
// ============================================
app.use((req, res, next) => {
    const path = req.path;
    const qs   = Object.keys(req.query).length
        ? '?' + new URLSearchParams(req.query).toString() : '';

    for (const [siteKey, cfg] of Object.entries(SITES_CONFIG)) {
        if (cfg.product_keywords && cfg.product_keywords.some(k => path.startsWith(k))) {
            return res.redirect(302, `/proxy/${siteKey}${path}${qs}`);
        }
    }
    // Amazon-style slug/dp paths: /Some-Product-Title/dp/ASIN
    if (/^\/[A-Za-z0-9%-]+\/dp\/[A-Z0-9]{10}/.test(path)) {
        return res.redirect(302, `/proxy/amazon-us${path}${qs}`);
    }

    next();
});

app.get('/', (req, res) => {
    res.send(`<html><body style="font-family:Arial;padding:30px">
<h1>Wasilbuy Proxy</h1>
<ul>
${Object.entries(SITES_CONFIG).map(([k,c]) => `<li><a href="/embed?site=${k}">${c.name}</a> ${c.useScraperApi ? '(via ScraperAPI)' : ''}</li>`).join('')}
</ul>
<p><a href="/test">Test page</a></p>
</body></html>`);
});

app.listen(PORT, () => {
    console.log(`
╔═══════════════════════════════════════════════════════╗
║  Wasilbuy Proxy with ScraperAPI                       ║
║                                                       ║
║  Test:   http://localhost:${PORT}/test                   ║
║  Embed:  http://localhost:${PORT}/embed?site=amazon-us   ║
║                                                       ║
║  Amazon → ScraperAPI (bot bypass)                     ║
║  eBay/Flipkart/etc → Direct proxy                     ║
║                                                       ║
║  If still seeing bot pages: set RENDER_JS = true      ║
║  (costs 5 credits/req instead of 1)                   ║
╚═══════════════════════════════════════════════════════╝
    `);
});
