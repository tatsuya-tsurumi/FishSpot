const prefectures = Object.freeze([
  '北海道', '青森県', '岩手県', '宮城県', '秋田県', '山形県', '福島県',
  '茨城県', '栃木県', '群馬県', '埼玉県', '千葉県', '東京都', '神奈川県',
  '新潟県', '富山県', '石川県', '福井県', '山梨県', '長野県',
  '岐阜県', '静岡県', '愛知県', '三重県',
  '滋賀県', '京都府', '大阪府', '兵庫県', '奈良県', '和歌山県',
  '鳥取県', '島根県', '岡山県', '広島県', '山口県',
  '徳島県', '香川県', '愛媛県', '高知県',
  '福岡県', '佐賀県', '長崎県', '熊本県', '大分県', '宮崎県', '鹿児島県', '沖縄県'
]);
const spotTypes = Object.freeze({
  port: '漁港・港湾',
  breakwater: '堤防',
  rocky_shore: '磯',
  surf: '砂浜・サーフ',
  sea_fishing_facility: '海釣り施設',
  river: '河川',
  lake_pond: '湖・池',
  managed_fishery: '管理釣り場',
  other: 'その他'
});
const facilityStatuses = Object.freeze(['available', 'unavailable', 'unknown']);
const fishingStatuses = Object.freeze(['allowed', 'restricted', 'prohibited', 'unknown']);
const sourceTypes = Object.freeze(['official', 'user']);
const userSources = Object.freeze([null, 'community', 'user']);
const verificationStatuses = Object.freeze(['verified', 'unverified']);
const fishSpeciesLimits = Object.freeze({ length: 40, count: 20, inputCount: 60 });

module.exports = {
  prefectures, spotTypes, facilityStatuses, fishingStatuses, sourceTypes, userSources,
  verificationStatuses, fishSpeciesLimits
};
