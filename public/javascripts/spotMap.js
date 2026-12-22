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

function showSpotMap(container) {
  const status = container.parentElement.querySelector('[data-map-status]');
  status.textContent = '地図を読み込んでいます。';
  try {
    const detail = container.hasAttribute('data-map-detail');
    const data = JSON.parse(container.dataset.mapData);
    // Leaflet's GeoJSON converter translates [longitude, latitude] for both views.
    const markers = L.geoJSON(data, {
      pointToLayer: (feature, latLng) => L.marker(latLng, {
        title: feature.properties.title,
        alt: feature.properties.title
      }),
      onEachFeature: (feature, marker) => marker.bindPopup(createSpotPopup(feature.properties, detail))
    });
    const map = L.map(container, {
      minZoom: 2, maxZoom: 18, zoomControl: false
    }).setView(detail ? markers.getBounds().getCenter() : [37.889, 139.692], detail ? 9 : 5);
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
      status.textContent = '地図タイルを読み込めません。釣り場の情報は一覧や詳細で確認できます。';
    });
    tiles.addTo(map);

    if (detail) {
      markers.addTo(map);
    } else {
      L.markerClusterGroup({ maxClusterRadius: 50, disableClusteringAtZoom: 15 })
        .addLayer(markers)
        .addTo(map);
    }
  } catch {
    status.hidden = false;
    status.textContent = '地図を表示できません。釣り場の情報は一覧や詳細で確認できます。';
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
