function setupVectorPositionPicker(map, container, markerElement) {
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
      marker.setLngLat(point);
    } else {
      marker = new maplibregl.Marker({ element: markerElement, draggable: true, anchor: 'bottom' })
        .setLngLat(point).addTo(map);
      marker.on('dragend', () => setPosition(marker.getLngLat()));
    }
  }

  function setPosition(lngLat) {
    if (!Number.isFinite(lngLat.lng) || !Number.isFinite(lngLat.lat) || Math.abs(lngLat.lat) > 90) return;
    revision++;
    const point = Math.abs(lngLat.lng) > 180 ? lngLat.wrap() : lngLat;
    longitude.value = String(point.lng);
    latitude.value = String(point.lat);
    positionStatus.textContent = '位置を指定済みです。';
    moveMarker(point);
  }

  if (longitude.value !== '' && latitude.value !== '') {
    const initial = [Number(longitude.value), Number(latitude.value)];
    map.jumpTo({ center: initial, zoom: 13 });
    moveMarker(initial);
  }
  map.on('click', event => {
    if (markerElement.contains(event.originalEvent.target)) return;
    setPosition(event.lngLat);
  });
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
      const { coordinates, approximate } = await response.json();
      if (requestedAt !== revision) return;
      if (!Array.isArray(coordinates) || coordinates.length !== 2 || !coordinates.every(Number.isFinite) ||
          Math.abs(coordinates[0]) > 180 || Math.abs(coordinates[1]) > 90) throw new Error('Invalid coordinates');
      setPosition(new maplibregl.LngLat(...coordinates));
      map.jumpTo({ center: coordinates, zoom: approximate ? 12 : 15 });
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
