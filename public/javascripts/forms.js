for (const button of document.querySelectorAll('[data-password-toggle]')) {
  const input = document.getElementById(button.getAttribute('aria-controls'));
  button.hidden = false;
  button.addEventListener('click', () => {
    const visible = input.type === 'password';
    input.type = visible ? 'text' : 'password';
    button.setAttribute('aria-pressed', String(visible));
    button.textContent = visible ? '非表示' : '表示';
  });
}

for (const form of document.querySelectorAll('[data-spot-form]')) {
  const input = form.querySelector('[data-photo-input]');
  const output = form.querySelector('[data-photo-previews]');
  const status = form.querySelector('[data-photo-status]');
  const submit = form.querySelector('[type="submit"]');
  let urls = [];
  let submitting = false;

  function renderPreviews() {
    urls.forEach(url => URL.revokeObjectURL(url));
    urls = [];
    output.replaceChildren();
    status.hidden = !input.files.length;
    status.textContent = input.files.length ? input.files.length + '枚を選択しました。' : '';
    [...input.files].forEach((file, index) => {
      const item = document.createElement('div');
      item.className = 'preview-card';
      if (['image/jpeg', 'image/png'].includes(file.type)) {
        const image = new Image();
        image.alt = '選択した写真 ' + (index + 1);
        image.src = URL.createObjectURL(file);
        urls.push(image.src);
        item.append(image);
      }
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'btn btn-outline-primary w-100';
      button.textContent = typeof DataTransfer === 'function' ? '写真 ' + (index + 1) + 'を取り消す' : '写真の選択を取り消す';
      button.addEventListener('click', () => {
        if (typeof DataTransfer === 'function') {
          const selection = new DataTransfer();
          [...input.files].forEach((photo, position) => {
            if (position !== index) selection.items.add(photo);
          });
          input.files = selection.files;
        } else {
          input.value = '';
        }
        renderPreviews();
        (output.querySelectorAll('button')[index] || output.querySelector('button') || input).focus();
      });
      item.append(button);
      output.append(item);
    });
  }

  input.addEventListener('change', renderPreviews);
  form.addEventListener('submit', event => {
    if (submitting) {
      event.preventDefault();
      return;
    }
    submitting = true;
    submit.disabled = true;
    submit.dataset.initialLabel ||= submit.textContent;
    submit.textContent = '保存中…';
    form.setAttribute('aria-busy', 'true');
  });
  window.addEventListener('pageshow', () => {
    submitting = false;
    submit.disabled = false;
    if (submit.dataset.initialLabel) submit.textContent = submit.dataset.initialLabel;
    form.removeAttribute('aria-busy');
    renderPreviews();
  });
}

for (const form of document.querySelectorAll('[data-account-change]')) {
  const submit = form.querySelector('button[type="submit"]');
  form.addEventListener('submit', event => {
    if (submit.disabled) {
      event.preventDefault();
      return;
    }
    submit.disabled = true;
    form.setAttribute('aria-busy', 'true');
  });
  window.addEventListener('pageshow', () => {
    submit.disabled = false;
    form.removeAttribute('aria-busy');
  });
}
