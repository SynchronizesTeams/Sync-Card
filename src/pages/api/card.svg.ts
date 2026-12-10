import type { APIRoute } from 'astro';
import fs from 'fs';
import path from 'path';
import QRCode from 'qrcode';

// XML Escaping function to prevent SVG rendering errors
function escapeXml(unsafe: string): string {
  return unsafe.replace(/[<>&'"]/g, (c) => {
    switch (c) {
      case '<': return '&lt;';
      case '>': return '&gt;';
      case '&': return '&amp;';
      case '\'': return '&apos;';
      case '"': return '&quot;';
      default: return c;
    }
  });
}

// Word-wrapping function for name
function wrapText(text: string, maxCharsPerLine: number): string[] {
  const words = text.split(' ');
  const lines: string[] = [];
  let currentLine = '';

  for (const word of words) {
    if (!word) continue;
    if (currentLine === '') {
      currentLine = word;
    } else if ((currentLine + ' ' + word).length <= maxCharsPerLine) {
      currentLine += ' ' + word;
    } else {
      lines.push(currentLine);
      currentLine = word;
    }
  }
  if (currentLine) {
    lines.push(currentLine);
  }
  return lines;
}

export const GET: APIRoute = async ({ request }) => {
  const url = new URL(request.url);
  const nama = url.searchParams.get('nama') || 'John Doe';
  const role = url.searchParams.get('role') || 'Software Engineer';
  const qrText = url.searchParams.get('qr') || 'https://github.com/johndoe';
  const gambarUrl = url.searchParams.get('gambar');
  const tagsParam = url.searchParams.get('tags') || 'HTML,CSS,JavaScript,React';
  const ig = url.searchParams.get('ig') || '@johndoe';
  const website = url.searchParams.get('website') || 'johndoe.com';

  // Check config flags (supports ?dark, ?dark=true, ?landscape, ?landscape=true)
  const isDark = url.searchParams.has('dark') || url.searchParams.get('dark') === 'true' || url.searchParams.get('theme') === 'dark';
  const isLandscape = url.searchParams.has('landscape') || url.searchParams.get('landscape') === 'true' || url.searchParams.get('pos') === 'landscape';

  // Parse image positioning & background custom settings
  const hasImgScale = url.searchParams.has('img_scale');
  const hasImgX = url.searchParams.has('img_x');
  const hasImgY = url.searchParams.has('img_y');

  let defaultScale = 1.0;
  let defaultX = 0;
  let defaultY = 0;

  // Presets to perfectly center and crop the default face avatar
  if (!gambarUrl) {
    if (isLandscape) {
      defaultScale = 1.5;
      defaultX = -34;
    } else {
      defaultScale = 1.33;
      defaultX = -26;
    }
  }

  const imgScale = hasImgScale ? parseFloat(url.searchParams.get('img_scale')!) : defaultScale;
  const imgX = hasImgX ? parseFloat(url.searchParams.get('img_x')!) : defaultX;
  const imgY = hasImgY ? parseFloat(url.searchParams.get('img_y')!) : defaultY;

  // Custom photo background color parameter
  let imgBg = url.searchParams.get('img_bg') || '';
  if (!imgBg) {
    imgBg = isDark ? '#3b82f6' : '#fca2a2';
  } else if (/^[0-9a-fA-F]{3,8}$/.test(imgBg)) {
    imgBg = '#' + imgBg;
  }

  const tags = tagsParam.split(',').map(t => t.trim()).filter(Boolean);

  // Transform and escape text inputs
  const uppercasedNama = nama.toUpperCase();
  const escapedNama = escapeXml(uppercasedNama);

  const uppercasedRole = role.toUpperCase();
  const escapedRole = escapeXml(uppercasedRole);

  const escapedIg = escapeXml(ig);
  const escapedWebsite = escapeXml(website);

  // Setup paths for default images
  const assetsDir = path.join(process.cwd(), 'public', 'assets');
  let defaultFaceBase64 = '';
  let logoBase64 = '';

  try {
    const defaultFaceBuffer = fs.readFileSync(path.join(assetsDir, 'face.png'));
    defaultFaceBase64 = `data:image/png;base64,${defaultFaceBuffer.toString('base64')}`;
  } catch (err) {
    console.error('Error reading default face image:', err);
  }

  try {
    const logoBuffer = fs.readFileSync(path.join(assetsDir, 'SynchronizeTeams Logo Dark(1)(1).png'));
    logoBase64 = `data:image/png;base64,${logoBuffer.toString('base64')}`;
  } catch (err) {
    console.error('Error reading logo image:', err);
  }

  // Handle avatar image embedding (fetch from web, read base64 raw, or load path from SQLite images.db)
  let avatarBase64 = defaultFaceBase64;
  if (gambarUrl) {
    if (gambarUrl.startsWith('db:')) {
      const id = gambarUrl.substring(3);
      try {
        const { getDb } = await import('../../utils/db');
        const db = getDb();
        const stmt = db.prepare('SELECT file_path, mime_type FROM images WHERE id = ?');
        const row = stmt.get(id) as { file_path: string, mime_type: string } | undefined;
        
        if (row && fs.existsSync(row.file_path)) {
          const buffer = fs.readFileSync(row.file_path);
          avatarBase64 = `data:${row.mime_type};base64,${buffer.toString('base64')}`;
        }
      } catch (error) {
        console.error('Failed to retrieve image from SQLite database:', id, error);
      }
    } else if (gambarUrl.startsWith('data:image/')) {
      avatarBase64 = gambarUrl;
    } else {
      try {
        const response = await fetch(gambarUrl);
        if (response.ok) {
          const arrayBuffer = await response.arrayBuffer();
          const buffer = Buffer.from(arrayBuffer);
          
          // Detect mime type from file signature magic bytes
          let contentType = response.headers.get('content-type') || 'image/png';
          if (buffer.length > 3 && buffer[0] === 0x47 && buffer[1] === 0x49 && buffer[2] === 0x46) {
            contentType = 'image/gif';
          } else if (buffer.length > 4 && buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4E && buffer[3] === 0x47) {
            contentType = 'image/png';
          } else if (buffer.length > 2 && buffer[0] === 0xFF && buffer[1] === 0xD8) {
            contentType = 'image/jpeg';
          }
          
          const base64 = buffer.toString('base64');
          avatarBase64 = `data:${contentType};base64,${base64}`;
        }
      } catch (error) {
        console.error('Failed to fetch user avatar from url:', gambarUrl, error);
      }
    }
  }

  // Generate QR Code path
  let qrPath = '';
  let qrScale = 4.4; 
  const qrTargetSize = isLandscape ? 116 : 110;
  try {
    const qrSvg = await QRCode.toString(qrText, {
      type: 'svg',
      margin: 0,
      color: {
        dark: '#111111',
        light: '#ffffff'
      }
    });

    const viewBoxMatch = qrSvg.match(/viewBox="0 0 (\d+) (\d+)"/);
    const qrGridSize = viewBoxMatch ? parseInt(viewBoxMatch[1], 10) : 25;
    qrScale = qrTargetSize / qrGridSize;

    const paths = qrSvg.match(/<path[^>]+>/g) || [];
    const strokePath = paths.find(p => p.includes('stroke='));
    const dMatch = strokePath ? strokePath.match(/d="([^"]+)"/) : null;
    
    if (dMatch) {
      qrPath = dMatch[1];
    }
  } catch (err) {
    console.error('Error generating QR code:', err);
  }

  // Calculate dynamic font size for name if too long
  let nameFontSize = 24;
  if (uppercasedNama.length > 15) {
    nameFontSize = Math.max(16, 24 - (uppercasedNama.length - 15) * 0.4);
  }

  // Word-wrap long names to prevent collisions with the photo card
  const maxChars = isLandscape ? 18 : 12;
  const nameLinesRaw = wrapText(uppercasedNama, maxChars);
  const nameLineHeight = nameFontSize * 1.05;
  const nameOffset = (nameLinesRaw.length - 1) * nameLineHeight;

  // Theme: portooooo board palette. Square 1px rules, panel fills, pixel type.
  const accent = '#8b43e4';
  const strokeColor = isDark ? '#f6f6f6' : '#000000';
  const textColor = isDark ? '#f6f6f6' : '#000000';
  const subtitleColor = accent;
  const cardBgColor = isDark ? '#111111' : '#f6f6f6';
  const panelColor = isDark ? '#1c1c1c' : '#e3e3e3';
  const gridStroke = isDark ? 'rgba(246,246,246,0.07)' : 'rgba(0,0,0,0.06)';
  const chipInk = isDark ? '#f6f6f6' : '#000000';

  // Unifont embedded so the pixel face survives GitHub's SVG proxy.
  let fontFaceCss = '';
  try {
    const fontBuffer = fs.readFileSync(path.join(process.cwd(), 'public', 'unifont-latin.woff2'));
    fontFaceCss = `@font-face{font-family:Unifont;font-style:normal;font-weight:400;src:url(data:font/woff2;base64,${fontBuffer.toString('base64')}) format('woff2');}`;
  } catch (err) {
    console.error('Error reading Unifont:', err);
  }
  const monoStyle = `${fontFaceCss}
        .mono { font-family: 'Unifont', ui-monospace, monospace; }`;

  let nameSvg = '';
  nameLinesRaw.forEach((line, i) => {
    const escapedLine = escapeXml(line);
    const lineY = (isLandscape ? 82 : 100) + (i * nameLineHeight);
    nameSvg += `<text x="${isLandscape ? 157 : 33}" y="${lineY}" class="mono" font-size="${nameFontSize}" fill="${textColor}">${escapedLine}</text>\n      `;
  });

  // Tags as square board chips.
  const tagLimitX = isLandscape ? 430 : 200;
  const tagBaseX = isLandscape ? 157 : 33;
  let curX = tagBaseX;
  let curY = isLandscape ? 122 + nameOffset : 292 + nameOffset;
  let tagsSvg = '';
  tags.forEach((tag) => {
    const uppercasedTag = tag.toUpperCase();
    const maxW = tagLimitX - tagBaseX;
    const tagW = Math.min(maxW, Math.max(44, uppercasedTag.length * 7 + 16));
    if (curX + tagW > tagLimitX) {
      curX = tagBaseX;
      curY += 26;
    }
    let label = uppercasedTag;
    const maxChars = Math.max(3, Math.floor((tagW - 12) / 7));
    if (label.length > maxChars) label = label.slice(0, maxChars - 1) + '…';
    tagsSvg += `<g>
        <rect x="${curX}" y="${curY}" width="${tagW}" height="20" fill="${panelColor}" stroke="${chipInk}" stroke-width="1" />
        <text x="${curX + tagW / 2}" y="${curY + 10}" class="mono" font-size="9.5" fill="${chipInk}" text-anchor="middle" dominant-baseline="middle">${escapeXml(label)}</text>
      </g>
      `;
    curX += tagW + 5;
  });

  const igTextWidth = ig.length * 7.5 + 24;
  const webTextWidth = website.length * 7.5 + 24;

  let igGroupX = 0;
  let webGroupX = 0;

  if (isLandscape) {
    igGroupX = 157 + 24;
    webGroupX = 583 - 24 - webTextWidth;
  } else {
    igGroupX = 33 + 20;
    webGroupX = 377 - 20 - webTextWidth;
  }

  let svgContent = '';

  if (isLandscape) {
    svgContent = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 620 320" width="620" height="320" fill="none">
      <defs>
        <pattern id="card-grid" width="20" height="20" patternUnits="userSpaceOnUse">
          <path d="M 20 0 L 0 0 0 20" fill="none" stroke="${gridStroke}" stroke-width="1"/>
        </pattern>
        ${avatarBase64 ? (avatarBase64.startsWith('data:image/gif') ? `
        <image href="${avatarBase64}" x="21" y="57" width="120" height="200" preserveAspectRatio="xMidYMax slice" transform="translate(${imgX}, ${imgY}) scale(${imgScale})" />` : `
        <pattern id="avatar-pattern" x="21" y="57" width="120" height="200" patternUnits="userSpaceOnUse">
          <image href="${avatarBase64}" xlink:href="${avatarBase64}" x="0" y="0" width="120" height="200" preserveAspectRatio="xMidYMax slice" transform="translate(${imgX}, ${imgY}) scale(${imgScale})" transform-origin="60 100" />
        </pattern>`) : ''}
        ${isDark ? `
        <filter id="invert-logo">
          <feColorMatrix type="matrix" values="
            -1  0  0  0  1
             0 -1  0  0  1
             0  0 -1  0  1
             0  0  0  1  0" />
        </filter>` : ''}
      </defs>

      <style>${monoStyle}</style>

      <!-- Card body: paper, 1px rule, faint grid -->
      <rect x="5" y="5" width="600" height="300" fill="${cardBgColor}" />
      <rect x="5" y="5" width="600" height="300" fill="url(#card-grid)" />
      <rect x="5" y="5" width="600" height="300" fill="none" stroke="${strokeColor}" stroke-width="1" />

      <!-- Header strip -->
      <rect x="5" y="5" width="600" height="36" fill="${panelColor}" />
      <line x1="5" y1="41" x2="605" y2="41" stroke="${strokeColor}" stroke-width="1" />
      <text x="15" y="27" class="mono" font-size="12" fill="${textColor}" letter-spacing="1">SYNC-CARD</text>
      <text x="590" y="27" class="mono" font-size="9" fill="${strokeColor}" text-anchor="end" opacity="0.65">ID / SVG</text>

      <!-- Avatar, square frame -->
      <rect x="21" y="57" width="120" height="200" fill="${imgBg}" stroke="${strokeColor}" stroke-width="1" />
      <rect x="21" y="57" width="120" height="200" fill="${avatarBase64 && avatarBase64.startsWith('data:image/gif') ? 'none' : 'url(#avatar-pattern)'}" stroke="${strokeColor}" stroke-width="1" />

      <!-- Name / role -->
      ${nameSvg.trim()}
      <text x="157" y="${101 + nameOffset}" class="mono" font-size="12" fill="${subtitleColor}">${escapedRole}</text>

      ${tagsSvg}

      <!-- Footer bar -->
      <rect x="157" y="207" width="426" height="44" fill="${panelColor}" stroke="${strokeColor}" stroke-width="1" />
      <g transform="translate(${igGroupX}, 217)">
        <rect x="0" y="2" width="20" height="20" stroke="${strokeColor}" stroke-width="1.5" fill="none" />
        <circle cx="10" cy="12" r="4" stroke="${strokeColor}" stroke-width="1.5" fill="none" />
        <circle cx="15" cy="7" r="1" fill="${strokeColor}" />
        <text x="28" y="12" class="mono" font-size="11" fill="${textColor}" dominant-baseline="middle">${escapedIg}</text>
      </g>
      <g transform="translate(${webGroupX}, 217)">
        <circle cx="10" cy="12" r="10" stroke="${strokeColor}" stroke-width="1.5" fill="none" />
        <path d="M10 2 C14.5 6, 14.5 18, 10 22 C5.5 18, 5.5 6, 10 2" stroke="${strokeColor}" stroke-width="1.5" fill="none" />
        <path d="M0 12h20" stroke="${strokeColor}" stroke-width="1.5" />
        <text x="28" y="12" class="mono" font-size="11" fill="${textColor}" dominant-baseline="middle">${escapedWebsite}</text>
      </g>

      <!-- QR box -->
      <rect x="447" y="57" width="136" height="136" fill="#ffffff" stroke="${strokeColor}" stroke-width="1" />
      ${qrPath ? `<path d="${qrPath}" stroke="#111111" stroke-width="1" shape-rendering="crispEdges" transform="translate(457, 67) scale(${qrScale})" />` : ''}
    </svg>`;
  } else {
    svgContent = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 420 490" width="420" height="490" fill="none">
      <defs>
        <pattern id="card-grid" width="20" height="20" patternUnits="userSpaceOnUse">
          <path d="M 20 0 L 0 0 0 20" fill="none" stroke="${gridStroke}" stroke-width="1"/>
        </pattern>
        ${avatarBase64 ? (avatarBase64.startsWith('data:image/gif') ? `
        <image href="${avatarBase64}" x="221" y="80" width="156" height="295" preserveAspectRatio="xMidYMax slice" transform="translate(${imgX}, ${imgY}) scale(${imgScale})" />` : `
        <pattern id="avatar-pattern" x="221" y="80" width="156" height="295" patternUnits="userSpaceOnUse">
          <image href="${avatarBase64}" xlink:href="${avatarBase64}" x="0" y="0" width="156" height="295" preserveAspectRatio="xMidYMax slice" transform="translate(${imgX}, ${imgY}) scale(${imgScale})" transform-origin="78 147.5" />
        </pattern>`) : ''}
        ${isDark ? `
        <filter id="invert-logo">
          <feColorMatrix type="matrix" values="
            -1  0  0  0  1
             0 -1  0  0  1
             0  0 -1  0  1
             0  0  0  1  0" />
        </filter>` : ''}
      </defs>

      <style>${monoStyle}</style>

      <!-- Card body: paper, 1px rule, faint grid -->
      <rect x="5" y="10" width="400" height="460" fill="${cardBgColor}" />
      <rect x="5" y="10" width="400" height="460" fill="url(#card-grid)" />
      <rect x="5" y="10" width="400" height="460" fill="none" stroke="${strokeColor}" stroke-width="1" />

      <!-- Header strip -->
      <rect x="5" y="10" width="400" height="38" fill="${panelColor}" />
      <line x1="5" y1="48" x2="405" y2="48" stroke="${strokeColor}" stroke-width="1" />
      <text x="15" y="34" class="mono" font-size="12" fill="${textColor}" letter-spacing="1">SYNC-CARD</text>
      <text x="395" y="34" class="mono" font-size="9" fill="${strokeColor}" text-anchor="end" opacity="0.65">ID / SVG</text>

      <!-- Name / role -->
      ${nameSvg.trim()}
      <text x="33" y="${118 + nameOffset}" class="mono" font-size="12" fill="${subtitleColor}">${escapedRole}</text>

      <!-- QR box -->
      <rect x="33" y="${150 + nameOffset}" width="130" height="130" fill="#ffffff" stroke="${strokeColor}" stroke-width="1" />
      ${qrPath ? `<path d="${qrPath}" stroke="#111111" stroke-width="1" shape-rendering="crispEdges" transform="translate(43, ${160 + nameOffset}) scale(${qrScale})" />` : ''}

      ${tagsSvg}

      <!-- Avatar, square frame -->
      <rect x="221" y="80" width="156" height="295" fill="${imgBg}" stroke="${strokeColor}" stroke-width="1" />
      <rect x="221" y="80" width="156" height="295" fill="${avatarBase64 && avatarBase64.startsWith('data:image/gif') ? 'none' : 'url(#avatar-pattern)'}" stroke="${strokeColor}" stroke-width="1" />

      <!-- Footer bar -->
      <rect x="33" y="410" width="344" height="44" fill="${panelColor}" stroke="${strokeColor}" stroke-width="1" />
      <g transform="translate(${igGroupX}, 420)">
        <rect x="0" y="2" width="20" height="20" stroke="${strokeColor}" stroke-width="1.5" fill="none" />
        <circle cx="10" cy="12" r="4" stroke="${strokeColor}" stroke-width="1.5" fill="none" />
        <circle cx="15" cy="7" r="1" fill="${strokeColor}" />
        <text x="28" y="12" class="mono" font-size="11" fill="${textColor}" dominant-baseline="middle">${escapedIg}</text>
      </g>
      <g transform="translate(${webGroupX}, 420)">
        <circle cx="10" cy="12" r="10" stroke="${strokeColor}" stroke-width="1.5" fill="none" />
        <path d="M10 2 C14.5 6, 14.5 18, 10 22 C5.5 18, 5.5 6, 10 2" stroke="${strokeColor}" stroke-width="1.5" fill="none" />
        <path d="M0 12h20" stroke="${strokeColor}" stroke-width="1.5" />
        <text x="28" y="12" class="mono" font-size="11" fill="${textColor}" dominant-baseline="middle">${escapedWebsite}</text>
      </g>
    </svg>`;
  }

  return new Response(svgContent, {
    status: 200,
    headers: {
      'Content-Type': 'image/svg+xml',
      'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0'
    }
  });
};
