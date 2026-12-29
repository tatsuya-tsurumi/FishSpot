const fallbackFiles = new Map([
  ['port', 'harbor.webp'],
  ['breakwater', 'breakwater.webp'],
  ['rocky_shore', 'rocky-shore.webp'],
  ['surf', 'beach.webp'],
  ['sea_fishing_facility', 'sea-fishing-park.webp'],
  ['river', 'river.webp'],
  ['lake_pond', 'lake.webp'],
  ['managed_fishery', 'managed-fishing.webp']
]);

const photoLabels = new Map([['actual', '現地写真'], ['surrounding', '周辺の写真']]);

function safeHttpsUrl(value) {
  if (typeof value !== 'string' || !/^https:\/\/[^/?#]/i.test(value) || /[\s\\\x00-\x1f\x7f]/u.test(value)) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.hostname && !url.port && !url.username && !url.password ? url : null;
  } catch {
    return null;
  }
}

function imageUrl(value) {
  const url = safeHttpsUrl(value);
  return url?.hostname === 'res.cloudinary.com' ? url.href : null;
}

const standardEdit = '縦横比維持・長辺1600px以内・WebP変換・EXIFなし';

function creditParts(text) {
  return text.split(/(https:\/\/[^\s<>"]+)/iu).filter(Boolean).map(part => {
    const url = safeHttpsUrl(part);
    return url ? { text: url.hostname, href: url.href } : { text: part };
  });
}

function displayCredit(metadata) {
  if (metadata.photoOrigin === 'operator') {
    const captured = /^(\d{4})-(0[1-9]|1[0-2])$/u.exec(metadata.photographedAt ?? '');
    return {
      operator: true,
      author: metadata.author,
      period: captured ? `${captured[1]}年${Number(captured[2])}月頃` : undefined
    };
  }
  const source = safeHttpsUrl(metadata.sourcePageUrl);
  const license = safeHttpsUrl(metadata.licenseUrl);
  const parts = (metadata.attribution ?? '').split(' / ').map(part => part.trim()).filter(Boolean);
  const sourceSuffix = ' ' + metadata.sourcePageUrl;
  const namedSource = parts.find(part => source && part.endsWith(sourceSuffix))?.slice(0, -sourceSuffix.length);
  const sourceName = source?.hostname === 'commons.wikimedia.org' ? 'Wikimedia Commons'
    : namedSource && /^[\p{L}\p{N} ._-]{1,80}$/u.test(namedSource) ? namedSource : source?.hostname;
  const omitStandardTitle = /^(?:CC BY(?:-SA)? 4\.0|CC0)$/u.test(metadata.license);
  const notes = new Set();

  for (const part of parts) {
    if (part === metadata.author || (source && part === sourceName + sourceSuffix) ||
        (license && part === metadata.license + ' ' + metadata.licenseUrl) ||
        part === `画像ファイル：${metadata.modification}` ||
        (metadata.modification === standardEdit && part === 'FishSpotで縮小・WebP化')) continue;
    const titleAndAuthor = /^「([^」]+)」 (.+)$/u.exec(part);
    if (titleAndAuthor?.[2] === metadata.author) {
      // Earlier CC attribution licences require the title when it was provided.
      if (!omitStandardTitle) notes.add('「' + titleAndAuthor[1] + '」');
    } else {
      notes.add(part);
    }
  }
  if (/^CC BY(?:-SA)? [23]\.[05]$/u.test(metadata.license)) {
    const edits = (metadata.modification ?? '').split('・').filter(edit => edit === '縮小' || edit === 'WebP変換');
    edits.push('表示時トリミング');
    notes.add('加工：' + edits.join('・'));
  }

  return {
    author: metadata.author,
    source: source?.href,
    sourceName,
    license: metadata.license,
    licenseUrl: license?.href,
    year: /^(\d{4})(?:-|$)/u.exec(metadata.photographedAt ?? '')?.[1],
    editLabel: metadata.modification?.includes('顔のぼかし') ? '画像加工・人物ぼかしあり'
      : metadata.modification ? '画像加工あり' : '',
    notes: [...notes].map(creditParts)
  };
}

function spotPhotos(spot) {
  const photos = (spot.images ?? []).flatMap(image => {
    const url = imageUrl(image.url);
    if (!url) return [];
    const metadata = image.officialPhoto;
    if (!metadata) return [{ url, label: '投稿写真' }];
    if (!photoLabels.has(metadata.subjectType)) return [];
    return [{
      url,
      label: photoLabels.get(metadata.subjectType),
      credit: displayCredit(metadata)
    }];
  });
  return photos.length ? photos : [{
    url: '/images/spots/' + (fallbackFiles.get(spot.spotType) ?? 'default.webp'),
    label: 'イメージ画像'
  }];
}

module.exports = { safeHttpsUrl, imageUrl, spotPhotos };
