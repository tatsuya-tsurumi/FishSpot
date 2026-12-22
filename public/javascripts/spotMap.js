function createSpotPopup({ id, title, location, spotType, fishSpecies }, detail) {
  const content = document.createElement('div');
  const heading = document.createElement(detail ? 'strong' : 'a');
  heading.textContent = title;
  if (!detail) heading.href = '/spots/' + encodeURIComponent(id);
  content.append(heading);
  for (const text of [location, spotType, fishSpecies && '対象魚：' + fishSpecies]) {
    if (!text) continue;
    const line = document.createElement('p');
    line.textContent = text;
    content.append(line);
  }
  return content;
}

function createBaseMap(container, status) {
  const map = L.map(container, {
    minZoom: 2, maxZoom: 18, zoomControl: false
  });
  L.control.zoom({ position: 'topright', zoomInTitle: '拡大', zoomOutTitle: '縮小' }).addTo(map);

  let loadedTile = false;
  const tiles = L.tileLayer('https://cyberjapandata.gsi.go.jp/xyz/std/{z}/{x}/{y}.png', {
    minZoom: 2,
    maxZoom: 18,
    noWrap: true,
    attribution: '<a href="https://maps.gsi.go.jp/development/ichiran.html">地理院タイル（標準地図）</a>'
  });
  tiles.on('loading', () => { loadedTile = false; });
  tiles.on('tileload', () => {
    loadedTile = true;
    status.hidden = true;
  });
  tiles.on('load', () => {
    if (loadedTile) return;
    status.hidden = false;
    status.textContent = '地図タイルを読み込めません。';
  });
  tiles.addTo(map);
  return map;
}

function showDefaultView(map) {
  const mobile = window.matchMedia('(max-width: 991px)').matches;
  map.setView([35.4, 139.9], mobile ? 8 : 9);
}

function setupPositionPicker(map, container) {
  const form = container.closest('form');
  const longitude = form.querySelector('[data-spot-longitude]');
  const latitude = form.querySelector('[data-spot-latitude]');
  const positionStatus = form.querySelector('[data-position-status]');
  const addressStatus = form.querySelector('[data-address-status]');
  const location = form.querySelector('[name="spot[location]"]');
  const lookup = form.querySelector('[data-address-lookup]');
  let marker;
  let revision = 0;

  function moveMarker(point) {
    if (marker) {
      marker.setLatLng(point);
    } else {
      marker = L.marker(point, { draggable: true, title: '釣り場の位置', alt: '釣り場の位置' }).addTo(map);
      marker.on('dragend', () => setPosition(marker.getLatLng()));
    }
  }

  function setPosition(latLng) {
    revision++;
    const point = L.latLng(latLng);
    const lng = point.lng < -180 || point.lng > 180 ? point.wrap().lng : point.lng;
    longitude.value = String(lng);
    latitude.value = String(point.lat);
    positionStatus.textContent = '位置を指定済みです。';
    moveMarker([point.lat, lng]);
  }

  if (longitude.value !== '' && latitude.value !== '') {
    const initial = [Number(latitude.value), Number(longitude.value)];
    map.setView(initial, 14);
    moveMarker(initial);
  } else {
    showDefaultView(map);
  }
  map.on('click', event => setPosition(event.latlng));
  location.addEventListener('input', () => {
    revision++;
    addressStatus.textContent = '';
  });
  lookup.disabled = false;
  lookup.addEventListener('click', async () => {
    const address = location.value.trim();
    if (!address) {
      addressStatus.textContent = '検索する住所を入力してください。地図からも位置を指定できます。';
      location.focus();
      return;
    }
    const requestedAt = revision;
    lookup.disabled = true;
    addressStatus.textContent = '住所を検索しています。';
    try {
      const response = await fetch('/spots/address-lookup', {
        method: 'POST',
        body: new URLSearchParams({ address, _csrf: form.querySelector('[name="_csrf"]').value })
      });
      if (requestedAt !== revision) return;
      if (!response.ok || response.redirected) {
        addressStatus.textContent = response.status === 404
          ? '住所が見つかりません。地図から位置を指定してください。'
          : '住所を検索できませんでした。地図から位置を指定できます。';
        return;
      }
      const { coordinates: [lng, lat], approximate } = await response.json();
      if (requestedAt !== revision) return;
      setPosition([lat, lng]);
      map.setView([lat, lng], approximate ? 13 : 16);
      addressStatus.textContent = approximate
        ? '概略位置を表示しています。釣り場に合わせてピンを調整してください。'
        : '住所の位置を表示しています。釣り場に合わせてピンを調整できます。';
    } catch {
      if (requestedAt === revision) addressStatus.textContent = '住所を検索できませんでした。地図から位置を指定できます。';
    } finally {
      lookup.disabled = false;
      if (addressStatus.textContent === '住所を検索しています。') addressStatus.textContent = '';
    }
  });
}

function showSpotMap(container) {
  const status = container.parentElement.querySelector('[data-map-status]');
  status.textContent = '地図を読み込んでいます。';
  try {
    const map = createBaseMap(container, status);
    if (container.hasAttribute('data-map-picker')) {
      setupPositionPicker(map, container);
      return;
    }

    const detail = container.hasAttribute('data-map-detail');
    const data = JSON.parse(container.dataset.mapData);
    // Leaflet converts existing GeoJSON [longitude, latitude] to LatLng.
    const markers = L.geoJSON(data, {
      pointToLayer: (feature, latLng) => L.marker(latLng, {
        title: feature.properties.title,
        alt: feature.properties.title
      }),
      onEachFeature: (feature, marker) => marker.bindPopup(createSpotPopup(feature.properties, detail))
    });
    const bounds = markers.getBounds();
    if (detail || (container.hasAttribute('data-filtered-map') && markers.getLayers().length === 1)) {
      map.setView(bounds.getCenter(), 14);
    } else if (container.hasAttribute('data-filtered-map') && bounds.isValid()) {
      map.fitBounds(bounds, { padding: [28, 28], maxZoom: 14 });
    } else {
      showDefaultView(map);
    }
    if (detail) {
      markers.addTo(map);
    } else {
      L.markerClusterGroup({ maxClusterRadius: 50, disableClusteringAtZoom: 15 })
        .addLayer(markers)
        .addTo(map);
    }
  } catch {
    status.hidden = false;
    status.textContent = '地図を表示できません。';
  }
}

for (const container of document.querySelectorAll('[data-spot-map]')) {
  if (container.hasAttribute('data-lazy-map') && typeof IntersectionObserver === 'function') {
    const observer = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return;
      observer.disconnect();
      showSpotMap(container);
    }, { rootMargin: '120px 0px' });
    observer.observe(container);
  } else {
    showSpotMap(container);
  }
}
