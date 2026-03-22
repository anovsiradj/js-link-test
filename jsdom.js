import { JSDOM } from "npm:jsdom";
import { readFileSync, writeFileSync } from "node:fs";

// Disable SSL verification for development/testing if needed
process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';

async function main() {
    // Load config
    let config;
    try {
        const configData = readFileSync('jsdom.json', 'utf8');
        config = JSON.parse(configData);
    } catch (err) {
        console.error('Error loading jsdom.json:', err.message);
        process.exit(1);
    }

    const { startUrl, limit, errorPath, errorType } = config;

    if (!startUrl) {
        console.error('Missing startUrl in jsdom.json');
        process.exit(1);
    }

    const visited = new Set();
    const errors = [];
    const sourceMap = new Map();

    const urlObj = new URL(startUrl);
    const targetHost = urlObj.host;

    console.log(`Starting crawl at: ${startUrl}`);
    console.log(`Target host: ${targetHost}`);
    console.log(`Limit: ${limit || 'None'}`);
    console.log(`Error path: ${errorPath || 'None'} (${errorType || 'N/A'})\n`);

    const queue = [startUrl];

    while (queue.length > 0) {
        if (limit && visited.size >= limit) {
            console.log(`\nLimit of ${limit} links reached. Stopping crawl.`);
            break;
        }

        const currentUrl = queue.shift();
        const u = new URL(currentUrl, startUrl);
        u.hash = '';
        const cleanUrl = u.href;

        if (visited.has(cleanUrl)) {
            continue;
        }

        visited.add(cleanUrl);
        console.log(`[${visited.size}] Fetching: ${currentUrl}`);

        try {
            const response = await fetch(currentUrl, {
                headers: { 'User-Agent': 'Mozilla/5.0 (Anoop Link Checker)' }
            });

            if (response.status >= 400) {
                console.log(`  -> Error Status: ${response.status}`);
                errors.push({
                    url: currentUrl,
                    status: response.status,
                    foundOn: sourceMap.get(cleanUrl) || 'Start URL'
                });
                continue;
            }

            const contentType = response.headers.get('content-type') || '';
            if (!contentType.includes('text/html')) {
                console.log(`  -> Skipping non-HTML: ${contentType}`);
                continue;
            }

            const html = await response.text();
            const dom = new JSDOM(html, { url: currentUrl });
            const document = dom.window.document;

            const links = Array.from(document.links);
            let addedCount = 0;

            for (const a of links) {
                try {
                    let href = a.href;
                    if (!href.startsWith('http')) continue;

                    const linkUrlObj = new URL(href);
                    if (linkUrlObj.host === targetHost) {
                        linkUrlObj.hash = '';
                        const nextUrl = linkUrlObj.href;

                        if (!visited.has(nextUrl) && !queue.includes(nextUrl)) {
                            queue.push(nextUrl);
                            sourceMap.set(nextUrl, currentUrl);
                            addedCount++;
                        }
                    }
                } catch (e) { }
            }
            console.log(`  -> Found ${links.length} total links (${addedCount} new same-host links)`);

        } catch (err) {
            console.error(`  -> Exception: ${err.message}`);
            errors.push({
                url: currentUrl,
                error: err.message,
                foundOn: sourceMap.get(cleanUrl) || 'Start URL'
            });
        }
    }

    console.log('\n--- Crawl Completed ---');
    console.log(`Total unique links visited: ${visited.size}`);
    console.log(`Total errors encountered: ${errors.length}`);

    if (errors.length > 0) {
        // console.log('\n--- Error Summary ---');
        // console.table(errors.map(e => ({ 'URL': e.url, 'Status/Error': e.status || e.error, 'Found On': e.foundOn })));

        if (errorPath) {
            if (errorType === 'json') {
                writeFileSync(errorPath, JSON.stringify(errors, null, 2));
                console.log(`\nErrors saved to ${errorPath}`);
            } else if (errorType === 'html') {
                const rows = errors.map(e => `<tr><td>${e.url}</td><td>${e.status || e.error}</td><td>${e.foundOn}</td></tr>`).join('');
                const html = `<html><head><title>Link Error Report</title><style>table{border-collapse:collapse;width:100%}th,td{border:1px solid #ddd;padding:8px}th{background-color:#f2f2f2}</style></head><body><h1>Link Error Report</h1><table><tr><th>URL</th><th>Status/Error</th><th>Found On</th></tr>${rows}</table></body></html>`;
                writeFileSync(errorPath, html);
                console.log(`\nErrors saved to ${errorPath}`);
            } else if (errorType === 'text') {
                const text = errors.map(e => `URL: ${e.url}\nStatus/Error: ${e.status || e.error}\nFound On: ${e.foundOn}\n-------------------`).join('\n');
                writeFileSync(errorPath, text);
                console.log(`\nErrors saved to ${errorPath}`);
            }
        }
    } else {
        console.log('\nNo errors found!');
    }
}

main().catch(err => {
    console.error('Fatal error:', err);
    process.exit(1);
});
