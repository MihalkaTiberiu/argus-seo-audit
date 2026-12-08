import type { Effort, Impact, Ideas, Issue, Platform, SeoPlugin } from '../shared/types';

export interface FixContext {
  platform: Platform;
  seoPlugin: SeoPlugin;
  ideas: Ideas;
  siteUrl: string;
}

const IMPACT: Record<string, Impact> = {
  http_error: 'high',
  http_not_found: 'high',
  redirect_loop: 'high',
  blocked_by_security: 'medium',
  broken_internal_link: 'high',
  missing_title: 'high',
  noindex_home: 'high',
  not_https: 'high',
  mixed_content: 'high',
  orphan_page: 'high',
  empty_content: 'high',
  duplicate_content: 'high',
  missing_llms: 'medium',
  ai_bots_blocked: 'high',
  thin_content: 'medium',
  missing_sitemap: 'medium',
  title_length: 'medium',
  duplicate_title: 'medium',
  missing_meta: 'medium',
  missing_h1: 'medium',
  canonical_mismatch: 'medium',
  deep_page: 'medium',
  missing_alt: 'low',
  missing_alt_many: 'medium',
  jsonld_invalid: 'medium',
  missing_viewport: 'medium',
  image_large: 'medium',
  cwv_poor: 'high',
  content_gap: 'medium',
  cannibalization: 'high',
  striking_distance: 'high',
  keyword_opportunity: 'medium',
  missing_faq_schema: 'medium',
  missing_about: 'medium',
  missing_author: 'medium',
  internal_links: 'medium',
};

const EFFORT: Record<string, Effort> = {
  missing_title: 'low',
  title_length: 'low',
  missing_meta: 'low',
  meta_length: 'low',
  duplicate_meta: 'low',
  missing_h1: 'low',
  multiple_h1: 'low',
  heading_skip: 'low',
  missing_alt: 'low',
  missing_alt_many: 'low',
  blocked_by_security: 'low',
  missing_viewport: 'low',
  missing_og: 'low',
  missing_canonical: 'low',
  missing_llms: 'low',
  ai_bots_blocked: 'low',
  missing_faq_schema: 'low',
  image_dimensions: 'low',
  noindex_home: 'low',
  broken_internal_link: 'low',
  http_not_found: 'medium',
  redirect_chain: 'medium',
  orphan_page: 'medium',
  internal_links: 'medium',
  jsonld_invalid: 'medium',
  missing_sitemap: 'low',
  missing_robots: 'low',
  striking_distance: 'medium',
  keyword_opportunity: 'medium',
  thin_content: 'high',
  empty_content: 'high',
  duplicate_content: 'high',
  cannibalization: 'high',
  content_gap: 'high',
  deep_page: 'medium',
  not_https: 'medium',
  mixed_content: 'medium',
  image_large: 'medium',
  cwv_poor: 'high',
  missing_about: 'medium',
  missing_author: 'medium',
  redirect_loop: 'medium',
  http_error: 'medium',
};

export function bucketFor(impact: Impact, effort: Effort): 'quick' | 'week' | 'strategic' {
  if (effort === 'high') return 'strategic';
  if (effort === 'low') return 'quick';
  if (impact === 'high') return 'week';
  return 'week';
}

function pluginLabel(plugin: SeoPlugin): string {
  if (plugin === 'yoast') return 'Yoast SEO';
  if (plugin === 'rankmath') return 'Rank Math';
  if (plugin === 'aioseo') return 'All in One SEO';
  return 'your SEO plugin';
}

function wpSnippet(plugin: SeoPlugin, field: 'title' | 'meta' | 'canonical' | 'noindex' | 'robots' | 'schema'): string {
  if (plugin === 'yoast') {
    if (field === 'title' || field === 'meta') return 'Open the page in WordPress, open the Yoast SEO sidebar, and edit the SEO title or meta description in the snippet preview. Update the page.';
    if (field === 'canonical') return 'In the Yoast SEO sidebar, open Advanced and set the canonical URL to the preferred address.';
    if (field === 'noindex') return 'In the Yoast SEO sidebar, open Advanced and set “Allow search engines to show this page” to Yes.';
    if (field === 'robots') return 'Go to Yoast SEO → Tools → File editor and edit robots.txt. If the file editor is disabled, edit robots.txt on the server.';
    if (field === 'schema') return 'In the Yoast SEO sidebar, open Schema and pick the page type. For FAQ, add a FAQ block (or a reusable block) so Yoast can output FAQPage schema.';
  }
  if (plugin === 'rankmath') {
    if (field === 'title' || field === 'meta') return 'Open the page, open the Rank Math panel, and edit the title or description in the snippet editor. Update the page.';
    if (field === 'canonical') return 'In Rank Math → Advanced, set the canonical URL.';
    if (field === 'noindex') return 'In Rank Math → Advanced, turn off the robots noindex toggle for this page.';
    if (field === 'robots') return 'Go to Rank Math → General Settings → Edit robots.txt.';
    if (field === 'schema') return 'In the Rank Math panel, open Schema and add FAQ, Article, or HowTo. Fill every required field.';
  }
  if (plugin === 'aioseo') {
    if (field === 'title' || field === 'meta') return 'Open the page, open AIOSEO, and edit the title or meta description. Update the page.';
    if (field === 'robots') return 'Go to AIOSEO → Tools → robots.txt editor.';
    if (field === 'schema') return 'Open AIOSEO → Schema on the page and add the matching type.';
  }
  if (field === 'title' || field === 'meta') return 'Edit the SEO title and meta description in your SEO plugin, or in the theme if you do not use one.';
  if (field === 'robots') return 'Edit the robots.txt file in the site root.';
  if (field === 'schema') return 'Add a JSON-LD script in the page head, or use your SEO plugin’s schema panel.';
  if (field === 'canonical') return 'Add <link rel="canonical" href="THE-PREFERRED-URL"> in the head, or set it in your SEO plugin.';
  return 'Change the robots meta in your SEO plugin so the page can be indexed.';
}

export function howToFix(issue: Issue, ctx: FixContext): string {
  const plugin = pluginLabel(ctx.seoPlugin);
  const urls = issue.urls.join('\n');
  const titleIdea = ctx.ideas.titles.find((t) => issue.urls.includes(t.url));
  const metaIdea = ctx.ideas.metas.find((t) => issue.urls.includes(t.url));
  const wp = ctx.platform === 'wordpress' || ctx.seoPlugin != null;
  const lead = '';

  switch (issue.code) {
    case 'missing_title':
    case 'title_length':
      return [
        lead,
        titleIdea ? `Proposed title (${titleIdea.proposed.length} characters): ${titleIdea.proposed}` : 'Write a 45–60 character title that names the topic. Keep the brand at the end only if it still fits.',
        titleIdea ? `Current: ${titleIdea.current || '(empty)'}. ${titleIdea.why}` : '',
        wp ? wpSnippet(ctx.seoPlugin, 'title') : 'Edit the <title> in the page template or CMS.',
        urls ? `URLs:\n${urls}` : '',
      ].filter(Boolean).join('\n\n');
    case 'missing_meta':
    case 'meta_length':
    case 'duplicate_meta':
      return [
        lead,
        metaIdea?.proposed ? `Proposed meta description: ${metaIdea.proposed}` : 'Write 120–155 characters. The first sentence should answer the query using facts already on the page. Do not invent claims.',
        wp ? wpSnippet(ctx.seoPlugin, 'meta') : '',
        urls ? `URLs:\n${urls}` : '',
      ].filter(Boolean).join('\n\n');
    case 'duplicate_title':
      return [
        'Review before applying. These indexable URLs share one title. Give each page its own title if they should both rank. Do not redirect them based on the title alone.',
        urls ? `URLs:\n${urls}` : '',
      ].filter(Boolean).join('\n\n');
    case 'duplicate_content':
      return [
        'Review before applying. The main text matches after shared template sentences were removed. Do not 301 a templated series, such as one URL pattern with a changing sign, card, or date.',
        urls ? `URLs:\n${urls}` : '',
      ].filter(Boolean).join('\n\n');
    case 'cannibalization':
      return [
        'Review before applying. These sibling pages use the same primary heading, and neither is the parent of the other. A hub with child pages is not cannibalisation. Do not redirect until you confirm they target the same query.',
        wp ? `Plugin detected: ${plugin}.` : '',
        urls ? `URLs:\n${urls}` : '',
      ].filter(Boolean).join('\n\n');
    case 'missing_h1':
    case 'multiple_h1':
    case 'heading_skip':
      return [
        'Use exactly one H1 that matches the topic. Follow with H2s, and only then H3s. Question-shaped H2s help answer engines.',
        'Use exactly one H1 in the content. In WordPress, do not let the theme print a second H1 in the header.',
        urls ? `URLs:\n${urls}` : '',
      ].filter(Boolean).join('\n\n');
    case 'thin_content':
    case 'empty_content':
      return [
        'Expand the page with a direct answer, then the useful detail, then an example. The word count in the evidence is main text only, after nav, footer, and sidebar were removed. Do not pad with repeated keywords.',
        urls ? `URLs:\n${urls}` : '',
      ].join('\n\n');
    case 'missing_alt':
    case 'missing_alt_many':
    case 'blocked_by_security':
      if (issue.code === 'blocked_by_security') {
        return ['The crawler was refused by the site or a firewall. Wait and run again, or raise the delay in Settings. Do not treat these URLs as broken pages.', urls ? `URLs:\n${urls}` : ''].filter(Boolean).join('\n\n');
      }
      return [
        'Set alt text only on the images counted above. In WordPress: Media Library → the image → Alternative text. One missing image on a page of many is a small fix, not a sitewide failure.',
        urls ? `URLs:\n${urls}` : '',
      ].join('\n\n');
    case 'image_large':
    case 'image_dimensions':
      return [
        'Export images near the display size, compress them, and set width and height. In WordPress, regenerate thumbnails after you replace the file.',
        urls ? `URLs:\n${urls}` : '',
      ].join('\n\n');
    case 'missing_canonical':
    case 'canonical_mismatch':
      return [wp ? wpSnippet(ctx.seoPlugin, 'canonical') : 'Set the canonical to the final HTTPS URL you want indexed.', urls ? `URLs:\n${urls}` : ''].filter(Boolean).join('\n\n');
    case 'noindex_home':
    case 'noindex':
      return [wp ? wpSnippet(ctx.seoPlugin, 'noindex') : 'Remove noindex from pages that should rank. Keep noindex on thin tag, search, and cart URLs.', urls ? `URLs:\n${urls}` : ''].join('\n\n');
    case 'missing_viewport':
      return 'Add this in the document head: <meta name="viewport" content="width=device-width, initial-scale=1">. In WordPress it belongs in the theme header.php or the theme’s head hook. A block theme should already include it.';
    case 'not_https':
      return 'Install a certificate (Let’s Encrypt is free). In WordPress set Settings → General so both URLs use https, then add a single 301 from HTTP to HTTPS at the host. Update internal links that still say http.';
    case 'mixed_content':
      return 'Search the database and theme for http:// image, script, and stylesheet URLs and change them to https://. In WordPress the Better Search Replace plugin can do this on wp_posts and wp_postmeta. Take a backup first.';
    case 'missing_robots':
    case 'ai_bots_blocked':
      return [
        wp ? wpSnippet(ctx.seoPlugin, 'robots') : 'Edit robots.txt in the site root.',
        'Keep a User-agent: * group that disallows /wp-admin/ and allows the rest. Do not use Disallow: / for GPTBot, Google-Extended, PerplexityBot, or ClaudeBot if you want the site used in AI answers.',
        'Add a Sitemap: line that points at your sitemap.',
        issue.detail,
      ].join('\n\n');
    case 'missing_sitemap':
      return wp
        ? `${plugin}: turn on XML sitemaps (Yoast → Settings → Site features, or Rank Math → Sitemap Settings). Then add the sitemap URL to robots.txt.`
        : 'Publish a sitemap.xml that lists the canonical URLs and reference it from robots.txt.';
    case 'jsonld_invalid':
    case 'missing_faq_schema':
      return [
        wp ? wpSnippet(ctx.seoPlugin, 'schema') : 'Add valid JSON-LD.',
        'For a FAQ, each question needs a name and an acceptedAnswer text. Do not mark up questions the page does not actually answer.',
        issue.detail,
      ].join('\n\n');
    case 'missing_og':
      return wp ? `Set the social title, description, and image in ${plugin}.` : 'Add og:title, og:description, and og:image.';
    case 'orphan_page':
    case 'internal_links':
    case 'deep_page':
      return ['Add a normal text link from a related page that is closer to the homepage. Use the page’s topic as the anchor, not “click here”.', ctx.ideas.internalLinks.slice(0, 5).map((l) => `From ${l.from} link to ${l.to} with anchor “${l.anchor}”. ${l.why}`).join('\n'), urls ? `URLs:\n${urls}` : ''].filter(Boolean).join('\n\n');
    case 'broken_internal_link':
    case 'http_not_found':
    case 'http_error':
    case 'redirect_chain':
    case 'redirect_loop':
      return ['Review before applying. If a URL really moved, a single 301 to the new address is appropriate only after you confirm the destination. If the page is gone, remove the links. Do not use this for a template series.', wp ? 'WordPress: use the Redirection plugin, or your SEO plugin’s redirect screen, only after that check.' : '', urls ? `URLs:\n${urls}` : ''].filter(Boolean).join('\n\n');
    case 'missing_llms':
      return `Create ${new URL(ctx.siteUrl).origin}/llms.txt as a plain text file. On WordPress you can place it in the site root (the same folder as wp-config.php’s parent, the public web root). Draft:\n\n${ctx.ideas.llmsTxtDraft}`;
    case 'missing_about':
    case 'missing_author':
      return wp
        ? 'Publish an About page and put a real byline on guides. In WordPress, fill the user profile (name and bio) and make sure the theme prints the author. Link the byline to an author archive.'
        : 'Add an about page, a contact path, and a byline that names a person or the studio.';
    case 'cwv_poor':
      return ['Start with the largest image (compress it, give it width and height, and do not lazy-load the hero). Reduce unused scripts. In WordPress, a caching plugin and fewer page-builder scripts usually move LCP and INP more than theme tweaks.', issue.detail].join('\n\n');
    case 'striking_distance':
      return ['These queries already earn impressions around positions 8–20 in Search Console. Improve the matching page: a tighter title, a first paragraph that answers the query, and one or two internal links from stronger pages. Do not create a second URL for the same query.', issue.detail].join('\n\n');
    case 'keyword_opportunity':
    case 'content_gap':
      return ['These are topics or queries where public results or competitor pages show a gap. Difficulty is an estimate from the result mix, not a volume. Either expand an existing URL or write one new page. Do not create two URLs for the same idea.', issue.detail].join('\n\n');
    case 'hreflang_invalid':
    case 'hreflang_missing_self':
      return ['Each language version should list itself and the others with valid codes (en, en-US, or x-default). If the site is one language, remove the broken hreflang tags rather than inventing translations.', urls ? `URLs:\n${urls}` : ''].join('\n\n');
    default:
      return [issue.detail, urls ? `URLs:\n${urls}` : ''].filter(Boolean).join('\n\n');
  }
}

export function impactOf(code: string): Impact {
  return IMPACT[code] ?? 'medium';
}

export function effortOf(code: string): Effort {
  return EFFORT[code] ?? 'medium';
}
