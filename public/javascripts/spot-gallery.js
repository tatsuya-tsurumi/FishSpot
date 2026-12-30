document.addEventListener('DOMContentLoaded', () => {
  const gallery = document.querySelector('[data-spot-gallery]');
  const Carousel = window.bootstrap?.Carousel;
  if (!gallery || !Carousel) return;

  const current = gallery.querySelector('[data-spot-gallery-current]');
  gallery.addEventListener('slid.bs.carousel', event => {
    current.textContent = String(event.to + 1);
  });
  Carousel.getOrCreateInstance(gallery, { interval: false, keyboard: true, touch: true });
});
