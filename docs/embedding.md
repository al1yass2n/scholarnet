# Embedding guides

Every setup needs the same three files, which you get from the [online maker](https://al1yass2n.github.io/scholarnet/make.html) or from the command line (`scholarnet refs.bib -o out`):

| File | What it is |
|---|---|
| `research-graph.js` | The `<research-graph>` element. |
| `graph.json` | Your full network. |
| `graph.home.json` | A smaller selection for a homepage (command line only). |

Put them in your site's static files, then add the element where the graph should appear:

```html
<script type="module" src="/scholarnet/research-graph.js"></script>
<research-graph src="/scholarnet/graph.json"></research-graph>
```

A good pattern is a compact graph on your homepage that links to a page with the full one:

```html
<research-graph src="/scholarnet/graph.home.json" view="compact" full-view-href="/network/"></research-graph>
```

If your site can't host extra files, download the single HTML page from the maker instead and show it in an iframe (see WordPress below).

**Updating.** When you add papers, rebuild the files and replace them. The command line can write straight into your site, for example `scholarnet refs.bib -o static/scholarnet`.

## Hugo, including Wowchemy and Hugo Blox

1. Put the three files in `static/scholarnet/`.
2. Copy [`examples/embeds/hugo/layouts/shortcodes/research-graph.html`](../examples/embeds/hugo/layouts/shortcodes/research-graph.html) to `layouts/shortcodes/research-graph.html` in your site.
3. Use the shortcode in any Markdown page:

```markdown
{{< research-graph >}}

{{< research-graph src="scholarnet/graph.home.json" view="compact" full="network/" >}}
```

In Wowchemy and Hugo Blox you can add a graph to the homepage with a Markdown block whose content is the shortcode.

If your bibliography is already in the site (for example a `publications.bib`), build from it directly: `scholarnet assets/publications.bib -o static/scholarnet`.

## Jekyll, including al-folio

1. Put the three files in `assets/scholarnet/`.
2. Copy [`examples/embeds/jekyll/_includes/research-graph.html`](../examples/embeds/jekyll/_includes/research-graph.html) to `_includes/research-graph.html`.
3. Use it in any page or post:

```liquid
{% include research-graph.html %}

{% include research-graph.html src="/assets/scholarnet/graph.home.json" view="compact" full="/network/" %}
```

al-folio keeps your publications in `_bibliography/papers.bib`, so you can build from that file:

```
scholarnet _bibliography/papers.bib --self "Lastname, Firstname" -o assets/scholarnet
```

## WordPress

WordPress's media library doesn't accept `.js` or `.json` files, so there are two options.

**Option A: iframe (works on most plans).** Download the single HTML page from the maker and host it somewhere that serves HTML: GitHub Pages, Netlify, or your own server. Then add a **Custom HTML** block:

```html
<iframe src="https://example.org/research-network.html" title="Research network"
  style="width:100%;height:720px;border:0;border-radius:12px" loading="lazy"></iframe>
```

**Option B: embed directly (self-hosted WordPress).** Upload the three files to `wp-content/uploads/scholarnet/` with your host's file manager or SFTP. Then add a **Custom HTML** block:

```html
<script type="module" src="/wp-content/uploads/scholarnet/research-graph.js"></script>
<research-graph src="/wp-content/uploads/scholarnet/graph.json"></research-graph>
```

On WordPress.com, custom scripts and iframes depend on your plan.

## Matching your site's dark mode

The graph follows the visitor's system setting. If your theme has its own dark-mode switch, mirror it into the `theme` attribute. Change the condition to match how your theme marks dark mode:

```html
<script>
  const isDark = () => document.documentElement.dataset.theme === "dark" || document.body.classList.contains("dark");
  const sync = () => document.querySelectorAll("research-graph").forEach((g) => g.setAttribute("theme", isDark() ? "dark" : "light"));
  new MutationObserver(sync).observe(document.documentElement, { attributes: true, subtree: true, attributeFilter: ["class", "data-theme"] });
  sync();
</script>
```

Colours can be matched too: see the CSS variables in the README.
