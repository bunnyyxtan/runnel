/** The size of public/share.png in pixels. Twice the usual 1200 by 630, so that it stays sharp. */
export const SHARE_SIZE = { width: 2400, height: 1260 };

const between = (html: string, pattern: RegExp): string => pattern.exec(html)?.[1] ?? '';

/** What X, Telegram and others show for a link. They need the full web address of the picture. */
export function shareTags(html: string, path: string, site: string): string {
  const title = between(html, /<title>([^<]+)<\/title>/);
  const description = between(html, /<meta name="description" content="([^"]+)"/);
  if (!site || !description) return '';
  const url = site + path.replace(/index\.html$/, '');
  return [
    `<link rel="canonical" href="${url}" />`,
    ...Object.entries({ 'og:type': 'website', 'og:site_name': '%BRAND%', 'og:url': url, 'og:title': title, 'og:description': description, 'og:image': `${site}/share.png`, 'og:image:width': SHARE_SIZE.width, 'og:image:height': SHARE_SIZE.height, 'og:image:alt': 'Three clients pay to three different addresses. The money adds up in one balance.' })
      .map(([name, content]) => `<meta property="${name}" content="${content}" />`),
    '<meta name="twitter:card" content="summary_large_image" />',
  ].join('\n    ');
}

interface Parts {
  brand: string;
  site: string;
  contact: string;
  top: string;
  bottom: string;
}
/** Puts the shared parts into one page, and the name everywhere. */
export const fillPage = (html: string, path: string, { brand, site, contact, top, bottom }: Parts): string => html
  .replace('</head>', () => `  ${shareTags(html, path, site)}\n  </head>`)
  .replace('<!-- top -->', () => top)
  .replace('<!-- contact -->', () => contactPart(contact))
  .replace('<!-- bottom -->', () => bottom)
  .replaceAll('%BRAND%', brand);

/** The comments keep Cloudflare from replacing an email address with a script. */
export function contactPart(contact: string): string {
  if (!contact) return '';
  const label = contact.replace(/^(mailto:|https:\/\/)/, '');
  return `<h2>Contact</h2>
      <p>For questions, or if something looks wrong, write to <!--email_off--><a href="${contact}">${label}</a><!--/email_off-->. We never ask for your 12 words or your password.</p>`;
}
