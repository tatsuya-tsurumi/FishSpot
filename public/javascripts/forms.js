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

for (const form of document.querySelectorAll('[data-account-change], [data-register-form]')) {
  const submit = form.querySelector('button[type="submit"]');
  const busyLabel = submit.dataset.busyLabel;
  const initialLabel = submit.textContent;
  form.addEventListener('submit', event => {
    if (submit.disabled) {
      event.preventDefault();
      return;
    }
    submit.disabled = true;
    if (busyLabel) submit.textContent = busyLabel;
    form.setAttribute('aria-busy', 'true');
  });
  window.addEventListener('pageshow', () => {
    submit.disabled = false;
    if (busyLabel) submit.textContent = initialLabel;
    form.removeAttribute('aria-busy');
  });
}

for (const editor of document.querySelectorAll('[data-fish-editor]')) {
  const input = editor.querySelector('#spot-fish');
  const tags = editor.querySelector('[data-fish-tags]');
  const status = editor.querySelector('[data-fish-status]');
  const maxTags = Number(editor.dataset.maxTags);

  function addFish() {
    const name = input.value.trim();
    if (!name) return;
    const existing = [...tags.querySelectorAll('input')];
    if (existing.some(tag => tag.value.trim() === name)) {
      input.value = '';
      status.textContent = 'この対象魚は追加済みです。';
    } else if (existing.length >= maxTags || name.length > input.maxLength) {
      status.textContent = `対象魚は${maxTags}種類まで、1種類${input.maxLength}文字まで追加できます。`;
    } else {
      const tag = document.createElement('li');
      tag.className = 'fish-tag';
      const label = document.createElement('span');
      label.textContent = name;
      const field = document.createElement('input');
      field.type = 'hidden';
      field.name = input.name;
      field.value = name;
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'btn btn-sm btn-outline-primary';
      remove.dataset.removeFish = '';
      remove.setAttribute('aria-label', name + 'を削除');
      remove.textContent = '×';
      tag.append(label, field, remove);
      tags.append(tag);
      input.value = '';
      status.textContent = name + 'を追加しました。';
    }
    input.focus();
  }

  editor.querySelector('[data-add-fish]').addEventListener('click', addFish);
  input.addEventListener('keydown', event => {
    if (event.key === 'Enter' && !event.isComposing && event.keyCode !== 229) {
      event.preventDefault();
      addFish();
    }
  });
  tags.addEventListener('click', event => {
    const button = event.target.closest('[data-remove-fish]');
    if (!button) return;
    const tag = button.closest('.fish-tag');
    status.textContent = tag.querySelector('span').textContent + 'を削除しました。';
    tag.remove();
    input.focus();
  });
}


for (const form of document.querySelectorAll('[data-report-form]')) {
  const submit = form.querySelector('button[type="submit"]');
  form.addEventListener('submit', event => {
    if (submit.disabled) {
      event.preventDefault();
      return;
    }
    submit.disabled = true;
  });
  window.addEventListener('pageshow', () => { submit.disabled = false; });
}
