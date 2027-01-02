const releaseDate = process.env.FISHSPOT_PUBLIC_RELEASE_DATE ?? '2027-01-03';
const date = new Date(releaseDate + 'T00:00:00Z');
if (!/^\d{4}-\d{2}-\d{2}$/u.test(releaseDate) ||
    Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== releaseDate) {
  throw new Error('FISHSPOT_PUBLIC_RELEASE_DATE は有効な YYYY-MM-DD の日付を指定してください。');
}

module.exports = Object.freeze({
  terms: Object.freeze({ title: '利用規約', heading: 'FishSpot 利用規約', version: '1.1', releaseDate }),
  privacy: Object.freeze({ title: 'プライバシーポリシー', heading: 'FishSpot プライバシーポリシー', version: '1.2', releaseDate }),
  credits: Object.freeze({ title: 'クレジット・出典', heading: 'クレジット・出典' })
});
