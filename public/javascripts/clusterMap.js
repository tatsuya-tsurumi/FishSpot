function initializeClusterMap(mapContainer) {
    const spots = JSON.parse(mapContainer.dataset.mapData);
    mapboxgl.accessToken = mapContainer.dataset.mapToken;
    const map = new mapboxgl.Map({
        container: mapContainer,
        style: 'mapbox://styles/mapbox/light-v11',
        center: [139.692, 37.889],
        zoom: 4.5
    });

    map.addControl(new mapboxgl.NavigationControl(), 'top-right');

    map.addControl(new MapboxLanguage());

    const status = mapContainer.parentElement.querySelector('[data-map-status]');
    map.on('error', () => {
        if (status) status.textContent = '地図を表示できません。地図ページを開いて再度お試しください。';
    });
    map.on('load', () => {
        status?.remove();
        map.addSource('spots', {
            type: 'geojson',
            data: spots,
            cluster: true,
            clusterMaxZoom: 14, 
            clusterRadius: 50 
        });

        map.addLayer({
            id: 'clusters',
            type: 'circle',
            source: 'spots',
            filter: ['has', 'point_count'],
            paint: {
                'circle-color': [
                    'step',
                    ['get', 'point_count'],
                    '#51bbd6',
                    10, '#fca311',
                    20, '#f28cb1'
                ],
                'circle-radius': [
                    'step',
                    ['get', 'point_count'],
                    20, 10,
                    30, 20,
                    40
                ]
            }
        });

        map.addLayer({
            id: 'cluster-count',
            type: 'symbol',
            source: 'spots',
            filter: ['has', 'point_count'],
            layout: {
                'text-field': ['get', 'point_count_abbreviated'],
                'text-font': ['DIN Offc Pro Medium', 'Arial Unicode MS Bold'],
                'text-size': 12
            },
            paint: {
              'text-color': '#ffffff'
          }
        });

        map.addLayer({
            id: 'unclustered-point',
            type: 'circle',
            source: 'spots',
            filter: ['!', ['has', 'point_count']],
            paint: {
                'circle-color': '#11b4da',
                'circle-radius': 6,
                'circle-stroke-width': 3,
                'circle-stroke-color': '#fff'
            }
        });

        map.on('click', 'clusters', (e) => {
            const features = map.queryRenderedFeatures(e.point, {
                layers: ['clusters']
            });
            if (!features.length) return;
            const clusterId = features[0].properties.cluster_id;
            map.getSource('spots').getClusterExpansionZoom(
                clusterId,
                (err, zoom) => {
                    if (err) return;

                    map.easeTo({
                        center: features[0].geometry.coordinates,
                        zoom: zoom
                    });
                }
            );
        });

        map.on('click', 'unclustered-point', (e) => {
          const { id, title, location, spotType, fishSpecies } = e.features[0].properties;
          const content = document.createElement('div');
          const link = document.createElement('a');
          link.href = '/spots/' + encodeURIComponent(id);
          link.textContent = title;
          const address = document.createElement('p');
          address.textContent = location;
          content.append(link, address);
          for (const text of [spotType, fishSpecies && '対象魚：' + fishSpecies]) {
            if (!text) continue;
            const line = document.createElement('p');
            line.textContent = text;
            content.append(line);
          }
            const coordinates = e.features[0].geometry.coordinates.slice();

            if (['mercator', 'equirectangular'].includes(map.getProjection().name)) {
                while (Math.abs(e.lngLat.lng - coordinates[0]) > 180) {
                    coordinates[0] += e.lngLat.lng > coordinates[0] ? 360 : -360;
                }
            }

            new mapboxgl.Popup()
                .setLngLat(coordinates)
                .setDOMContent(content)
                .addTo(map);
        });

        map.on('mouseenter', 'clusters', () => {
            map.getCanvas().style.cursor = 'pointer';
        });
        map.on('mouseleave', 'clusters', () => {
            map.getCanvas().style.cursor = '';
        });
        map.on('mouseenter', 'unclustered-point', () => {
            map.getCanvas().style.cursor = 'pointer';
        });
        map.on('mouseleave', 'unclustered-point', () => {
            map.getCanvas().style.cursor = '';
        });
    });
}

const mapContainer = document.getElementById('cluster-map');

function loadMapScript(path) {
    return new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = 'https://api.mapbox.com/mapbox-gl-js/' + path;
        script.onload = resolve;
        script.onerror = reject;
        document.head.append(script);
    });
}

async function loadHomeMap(container) {
    const status = container.parentElement.querySelector('[data-map-status]');
    status.textContent = '地図を読み込んでいます。';
    const stylesheet = document.createElement('link');
    stylesheet.rel = 'stylesheet';
    stylesheet.href = 'https://api.mapbox.com/mapbox-gl-js/v3.10.0/mapbox-gl.css';
    document.head.append(stylesheet);
    try {
        await loadMapScript('v3.10.0/mapbox-gl.js');
        await loadMapScript('plugins/mapbox-gl-language/v1.0.0/mapbox-gl-language.js');
        initializeClusterMap(container);
    } catch {
        status.textContent = '地図を表示できません。地図ページを開いて再度お試しください。';
    }
}

if (mapContainer?.hasAttribute('data-lazy-map')) {
    if (typeof IntersectionObserver === 'function') {
        const observer = new IntersectionObserver(entries => {
            if (!entries.some(entry => entry.isIntersecting)) return;
            observer.disconnect();
            loadHomeMap(mapContainer);
        }, { rootMargin: '120px 0px' });
        observer.observe(mapContainer);
    } else {
        loadHomeMap(mapContainer);
    }
} else if (mapContainer) {
    initializeClusterMap(mapContainer);
}
