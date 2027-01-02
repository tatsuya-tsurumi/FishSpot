const commonOfficialLines = new Set([
  '座標は代表地点であり、釣り可能区域を示すものではありません。',
  '利用可能であることを管理者に確認するまでは、釣りや立入りを控えてください。',
  'ピンを釣りや立入りの目印にしないでください。',
  '釣りは管理者の案内図で示された磯浜の指定区間に限ります。'
]);
const specificPins = new Set([
  'ピンは緑地内の陸側の代表地点です。',
  'ピンは砂浜の代表地点です。',
  'ピンはマリーナの陸側の施設付近です。',
  'ピンは公園の陸側です。',
  'ピンは公園内の陸側の代表地点です。',
  '地図のピンは桟橋横の海面にある代表位置です。'
]);
const descriptionPins = new Set([
  'ピンは園地内を示しており、堤体上ではありません。',
  'ピンは女川港の離島航路ターミナル脇の船着き桟橋付近です。',
  '地図のピンは桟橋付近の海面を示します。'
]);

function detailNotice(spot, hasMap) {
  const official = spot.sourceType === 'official';
  const unconfirmed = official && spot.fishingStatus === 'unknown';
  let text = spot.rules?.trim() ?? '';
  let description = spot.description ?? '';
  if (!official) return { text, representative: '', unconfirmed, description };
  let representative = '';
  const parts = text.split(/(?<=。)\s*/u).filter(Boolean);
  const uniqueParts = parts.filter(line => {
    if (hasMap && specificPins.has(line)) {
      representative = line;
      return false;
    }
    // Keep the conservative wording when the standard warning does not apply.
    if (line === '利用可能であることを管理者に確認するまでは、釣りや立入りを控えてください。') return !unconfirmed;
    if (line === '釣りは管理者の案内図で示された磯浜の指定区間に限ります。') {
      return !parts.includes('磯浜の指定区域のみ。');
    }
    if (description.includes('地震後の開放・復旧状況は未確認です。') &&
        line === '地震後の開放・復旧状況を確認できていません。') return false;
    return !hasMap || !commonOfficialLines.has(line);
  });
  text = uniqueParts.map(line => line === '掲載写真は2022年3月の撮影で、地震後の開放・復旧状況は未確認です。' &&
    description.includes('地震後の開放・復旧状況は未確認です。') ? '掲載写真は2022年3月撮影です。' : line).join('');
  const descriptionLines = description.split(/(?<=。)\s*/u).filter(line => line !== '現地の規制を確認してください。');
  if (hasMap) {
    description = descriptionLines.filter(line => {
      if (!descriptionPins.has(line)) return true;
      if (!representative) representative = line;
      return false;
    }).join('');
    if (!representative) representative = '地図のピンは代表地点です。';
  } else {
    description = descriptionLines.join('');
  }
  if (hasMap && !parts.includes('釣り座や立入地点を示すものではありません。')) {
    representative += '釣り可能範囲や立入り地点を示すものではありません。';
  }
  return { text, representative, unconfirmed, description };
}

module.exports = detailNotice;
