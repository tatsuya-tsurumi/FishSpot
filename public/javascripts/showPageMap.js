const mapContainer = document.getElementById('map');
const spot = JSON.parse(mapContainer.dataset.mapData);
if (spot) {
  mapboxgl.accessToken = mapContainer.dataset.mapToken;
  const map = new mapboxgl.Map({
    container: mapContainer,
    style: 'mapbox://styles/mapbox/streets-v12',
    center: spot.geometry.coordinates,
    zoom: 9
  });
  map.addControl(new mapboxgl.NavigationControl());
  map.addControl(new MapboxLanguage());

  const content = document.createElement('div');
  const title = document.createElement('h4');
  const location = document.createElement('p');
  title.textContent = spot.properties.title;
  location.textContent = spot.properties.location;
  content.append(title, location);
  new mapboxgl.Marker({ rotation: 45 })
    .setLngLat(spot.geometry.coordinates)
    .setPopup(new mapboxgl.Popup({ offset: 25 }).setDOMContent(content))
    .addTo(map);
}
