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
      credit: {
        author: metadata.author,
        source: safeHttpsUrl(metadata.sourcePageUrl)?.href,
        license: metadata.license,
        licenseUrl: safeHttpsUrl(metadata.licenseUrl)?.href,
        year: /^(\d{4})(?:-|$)/u.exec(metadata.photographedAt ?? '')?.[1],
        modification: metadata.modification,
        attribution: metadata.creditRequired ? metadata.attribution : null
      }
    }];
  });
  return photos.length ? photos : [{
    url: '/images/spots/' + (fallbackFiles.get(spot.spotType) ?? 'default.webp'),
    label: 'イメージ画像'
  }];
}

module.exports = { safeHttpsUrl, imageUrl, spotPhotos };
