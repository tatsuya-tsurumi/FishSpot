(() => {
  const section = document.querySelector('[data-weather-url]');
  if (!section) return;

  const status = section.querySelector('[data-weather-status]');
  const content = section.querySelector('[data-weather-content]');
  const formatter = new Intl.DateTimeFormat('ja-JP', {
    timeZone: 'Asia/Tokyo', dateStyle: 'short', timeStyle: 'short'
  });
  const compass = ['北', '北東', '東', '南東', '南', '南西', '西', '北西'];
  const conditions = [
    [[0], '☀', '晴れ'],
    [[1, 2], '🌤', '晴れ時々曇り'],
    [[3], '☁', '曇り'],
    [[45, 48], '≋', '霧'],
    [[51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82], '☂', '雨'],
    [[71, 73, 75, 77, 85, 86], '❄', '雪'],
    [[95, 96, 99], '⚡', '雷雨']
  ];
  const dash = '―';

  function weatherIcon(code) {
    const condition = conditions.find(([codes]) => codes.includes(code));
    if (!condition) return dash;
    const [, icon, label] = condition;
    const span = document.createElement('span');
    span.textContent = icon;
    span.setAttribute('role', 'img');
    span.setAttribute('aria-label', label);
    span.title = label;
    return span;
  }

  function wind(direction) {
    if (!Number.isFinite(direction)) return dash;
    const label = document.createElement('span');
    const arrow = document.createElement('span');
    arrow.className = 'weather-wind-arrow';
    arrow.textContent = '↑';
    arrow.style.transform = 'rotate(' + (direction + 180) + 'deg)';
    arrow.setAttribute('aria-hidden', 'true');
    label.append(arrow, ' ' + compass[Math.round(direction / 45) % 8]);
    return label;
  }

  function forecastTable({ date, slots }) {
    const table = document.createElement('table');
    table.createCaption().textContent = date + '（日本時間）';
    const header = table.createTHead().insertRow();
    const column = value => {
      const th = document.createElement('th');
      th.scope = 'col';
      th.textContent = value;
      header.append(th);
    };
    column('時間');
    for (const { hour } of slots) column(String(hour).padStart(2, '0') + ':00');

    const body = table.createTBody();
    const value = number => Number.isFinite(number) ? String(number) : dash;
    for (const [label, format] of [
      ['天気', slot => weatherIcon(slot.code)],
      ['気温（℃）', slot => value(slot.temperature)],
      ['降水確率（%）', slot => value(slot.rain)],
      ['風速（m/s）', slot => value(slot.windSpeed)],
      ['風向', slot => wind(slot.windDirection)]
    ]) {
      const row = body.insertRow();
      const heading = document.createElement('th');
      heading.scope = 'row';
      heading.textContent = label;
      row.append(heading);
      for (const slot of slots) row.insertCell().append(format(slot));
    }
    return table;
  }

  fetch(section.dataset.weatherUrl)
    .then(response => {
      if (!response.ok) throw new Error('Forecast unavailable');
      return response.json();
    })
    .then(({ days, fetchedAt }) => {
      const time = section.querySelector('[data-weather-time]');
      time.textContent = formatter.format(new Date(fetchedAt));
      time.dateTime = fetchedAt;
      section.querySelector('#weather-today').append(forecastTable(days[0]));
      section.querySelector('#weather-tomorrow').append(forecastTable(days[1]));
      content.hidden = false;
      status.hidden = true;
    })
    .catch(() => { status.textContent = '天気予報を取得できません。時間をおいて再度お試しください。'; });
})();
