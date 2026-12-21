if (spot) {
  mapboxgl.accessToken = mapToken;
  const map = new mapboxgl.Map({
    container: 'map',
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
