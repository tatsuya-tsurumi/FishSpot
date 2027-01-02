(() => {
  const container = document.querySelector('[data-vector-spot-map]');
  const picker = container.hasAttribute('data-map-picker');
  const detail = container.hasAttribute('data-map-detail');
  const status = container.parentElement.querySelector('[data-map-status]');
  const source = 'fishspot-spots';
  const clusters = 'fishspot-clusters';
  const pins = 'fishspot-pins';
  const green = '#244a40';
  const unavailable = () => {
    status.hidden = false;
    status.textContent = picker
      ? '地図を表示できません。新しく位置を指定するには、地図を利用できる環境で開き直してください。'
      : '地図を表示できません。釣り場の所在地はページ内の情報で確認できます。';
  };

  function popupContent({ id, title, location, spotType, fishSpecies, hasNotice, fishingUnconfirmed }) {
    const content = document.createElement('div');
    const link = document.createElement('a');
    link.href = '/spots/' + encodeURIComponent(id);
    link.textContent = title;
    content.append(link);
    for (const text of [location, spotType, fishSpecies && '対象魚：' + fishSpecies,
      fishingUnconfirmed && '釣り・立入りの可否は未確認です。']) {
      if (!text) continue;
      const line = document.createElement('p');
      line.className = 'mb-1';
      line.textContent = text;
      content.append(line);
    }
    if (hasNotice) {
      const noticeLink = document.createElement('a');
      noticeLink.href = link.href + '#spot-notice';
      noticeLink.textContent = '注意事項を確認する';
      content.append(noticeLink);
    }
    return content;
  }

  function pinImage() {
    const canvas = document.createElement('canvas');
    canvas.width = 32;
    canvas.height = 40;
    const ctx = canvas.getContext('2d');
    const pin = new Path2D('M16 38C12 31 2 24 2 16a14 14 0 0 1 28 0c0 8-10 15-14 22Z');
    ctx.fillStyle = green;
    ctx.fill(pin);
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 2;
    ctx.stroke(pin);
    ctx.beginPath();
    ctx.arc(16, 16, 4, 0, 2 * Math.PI);
    ctx.fillStyle = '#fff';
    ctx.fill();
    return canvas;
  }

  function addSpots(map, data) {
    map.addSource(source, { type: 'geojson', data, cluster: true, clusterRadius: 45, clusterMaxZoom: 13 });
    const canvas = pinImage();
    map.addImage('fishspot-pin', canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height));
    map.addLayer({
      id: clusters,
      type: 'circle',
      source,
      filter: ['has', 'point_count'],
      paint: { 'circle-radius': 18, 'circle-color': green, 'circle-stroke-color': '#fff', 'circle-stroke-width': 2 }
    });
    map.addLayer({
      id: 'fishspot-cluster-count',
      type: 'symbol',
      source,
      filter: ['has', 'point_count'],
      layout: {
        'text-field': ['get', 'point_count_abbreviated'],
        'text-font': ['NotoSansCJKjp-Regular'],
        'text-size': 13,
        'text-allow-overlap': true
      },
      paint: { 'text-color': '#fff' }
    });
    map.addLayer({
      id: pins,
      type: 'symbol',
      source,
      filter: ['!', ['has', 'point_count']],
      layout: { 'icon-image': 'fishspot-pin', 'icon-anchor': 'bottom', 'icon-allow-overlap': true }
    });

    let popup;
    map.on('click', pins, ({ features: [feature] }) => {
      popup?.remove();
      popup = new maplibregl.Popup({ offset: 19, maxWidth: '240px' })
        .setLngLat(feature.geometry.coordinates)
        .setDOMContent(popupContent(feature.properties))
        .addTo(map);
    });
    map.on('click', clusters, async ({ features: [feature] }) => {
      try {
        const zoom = await map.getSource(source).getClusterExpansionZoom(feature.properties.cluster_id);
        map.easeTo({ center: feature.geometry.coordinates, zoom });
      } catch {
        // A cluster can disappear while the map is moving.
      }
    });
    for (const layer of [clusters, pins]) {
      map.on('mouseenter', layer, () => { map.getCanvas().style.cursor = 'pointer'; });
      map.on('mouseleave', layer, () => { map.getCanvas().style.cursor = ''; });
    }
  }

  try {
    const data = picker ? null : JSON.parse(container.dataset.mapData);
    const mobile = matchMedia('(max-width: 991px)').matches;
    maplibregl.setWorkerUrl('/vendor/maplibre/maplibre-gl-csp-worker.js');
    const map = new maplibregl.Map({
      container,
      style: '/maps/fishspot-style.json',
      center: [139.9, 35.4],
      // MapLibre uses 512 px tiles for its camera scale; match the previous 256 px Leaflet view.
      zoom: mobile ? 7 : 8,
      minZoom: 4,
      // The detailed GSI layers exclude zoom 18; keep them visible at the limit.
      maxZoom: 17.99,
      renderWorldCopies: false,
      dragRotate: false,
      pitchWithRotate: false,
      touchPitch: false,
      attributionControl: { compact: false },
      locale: {
        'Map.Title': '釣り場の地図を操作',
        'NavigationControl.ZoomIn': '拡大',
        'NavigationControl.ZoomOut': '縮小',
        'Popup.Close': '閉じる'
      }
    });
    map.touchZoomRotate.disableRotation();
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }));
    if (detail) {
      map.jumpTo({ center: data.geometry.coordinates, zoom: 13 });
    } else if (container.hasAttribute('data-filtered-map') && data.features.length === 1) {
      map.jumpTo({ center: data.features[0].geometry.coordinates, zoom: 13 });
    } else if (container.hasAttribute('data-filtered-map') && data.features.length > 1) {
      const bounds = new maplibregl.LngLatBounds();
      for (const feature of data.features) bounds.extend(feature.geometry.coordinates);
      map.fitBounds(bounds, { padding: 28, maxZoom: 13, duration: 0 });
    }
    map.once('load', () => {
      if (picker || detail) {
        const marker = new Image();
        marker.src = pinImage().toDataURL();
        marker.alt = '釣り場の位置';
        if (picker) setupVectorPositionPicker(map, container, marker);
        else new maplibregl.Marker({ element: marker, anchor: 'bottom' }).setLngLat(data.geometry.coordinates).addTo(map);
      } else {
        addSpots(map, data);
      }
      status.hidden = true;
      // Load ocean coverage after the GSI map and its controls are ready.
      map.addSource('fishspot-ocean-source', {
        type: 'vector',
        url: 'https://tiles.openfreemap.org/planet',
        attribution: '<a href="https://openmaptiles.org/" target="_blank" rel="noopener">© OpenMapTiles</a> ' +
          '<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap contributors</a>'
      });
      map.addLayer({
        id: 'fishspot-ocean',
        type: 'fill',
        source: 'fishspot-ocean-source',
        'source-layer': 'water',
        filter: ['==', ['get', 'class'], 'ocean'],
        paint: { 'fill-color': map.getPaintProperty('gsibv-vectortile-layer-880', 'fill-color') }
      }, 'gsibv-vectortile-layer-873');
    });
    map.on('error', () => {
      if (!status.hidden && !map.isStyleLoaded()) unavailable();
    });
  } catch {
    unavailable();
  }
})();
