const measurementId = import.meta.env.VITE_GA_MEASUREMENT_ID;

function gtag() {
  window.dataLayer.push(arguments); // gtag.js expects the arguments object itself
}

export const startAnalytics = () => {
  if (!measurementId) return;
  window.dataLayer = window.dataLayer ?? [];
  const script = document.createElement('script');
  script.async = true;
  script.src = `https://www.googletagmanager.com/gtag/js?id=${measurementId}`;
  document.head.append(script);
  gtag('js', new Date());
  // Only origin + path: the query string can hold a share token.
  gtag('config', measurementId, { page_location: location.origin + location.pathname });
};

/** Sends a GA4 custom event. Never pass names, titles or other personal data. */
export const trackEvent = (name, params = {}) => {
  if (measurementId) gtag('event', name, params);
};
