// Marks the page as having JavaScript before the first paint, so the homepage demos lay out once
// instead of jumping from their no-JavaScript layout. A file and not an inline script: the site
// policy is `script-src 'self'`. Served without a hash, and revalidated on every visit (Caddyfile).
document.documentElement.classList.add("js")
