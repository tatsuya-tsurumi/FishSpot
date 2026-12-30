(() => {
  const form = document.querySelector('[data-spot-form]');
  if (!form) return;

  const location = form.querySelector('#spot-location');
  const prefecture = form.querySelector('#spot-prefecture');
  const status = form.querySelector('#spot-prefecture-status');
  const serverMessage = form.querySelector('#spot-prefecture-error')?.textContent;
  const names = Array.from(prefecture.options, option => option.value).filter(Boolean);
  const savedLocation = form.dataset.savedLocation?.trim();
  const savedPrefecture = form.dataset.savedPrefecture;
  let autoSelected = false;

  function update(autofill) {
    const address = location.value.trim();
    const inferred = names.find(name => address.startsWith(name));
    const savedAddress = address === savedLocation && Boolean(savedPrefecture);

    if (autofill && (autoSelected || !prefecture.value)) {
      prefecture.value = (savedAddress ? savedPrefecture : inferred) ?? '';
      autoSelected = !savedAddress && Boolean(prefecture.value);
    }

    let message = '';
    if (address && !inferred && !prefecture.value) {
      message = '所在地から都道府県を判定できません。都道府県を選択してください。';
    } else if (inferred && prefecture.value !== inferred && !(savedAddress && prefecture.value === savedPrefecture)) {
      message = `所在地は${inferred}で始まっています。所在地と都道府県を確認してください。`;
    } else if (autoSelected) {
      message = `所在地から${prefecture.value}を選択しました。`;
    }
    if (message === serverMessage) message = '';
    if (status.textContent !== message) status.textContent = message;
  }

  location.addEventListener('input', () => update(true));
  prefecture.addEventListener('change', () => {
    autoSelected = false;
    update(false);
  });
  update(false);
})();
