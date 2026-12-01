// Shared by extension pages, the classic service worker and video controls.
// Only fixed campaign labels travel to the pricing page; no document/video data.
(() => {
  const PRICING_URL='https://jotlayer.com/sidepdf/pricing';
  const features=['general','notebook_library','video_notes','slide_scanning','editable_projects','page_layouts','favourite_colours','favourite_sizes'];
  const placements=['toolbar','feature_pitch','settings','onboarding','whats_new','video_capture','slide_scanner','update_slideshow','update_slideshow_slide_scanning'];
  const contents=new Set(features.flatMap(feature=>placements.map(placement=>feature+'_'+placement)));
  const fields=['utm_source','utm_medium','utm_campaign','utm_content'];
  function browserSource(nav=globalThis.navigator) {
    const ua=nav?.userAgent||'',brands=nav?.userAgentData?.brands||[];
    if(/Edg(?:A|iOS)?\//i.test(ua) || brands.some(b=>/Microsoft Edge/i.test(b.brand)))return 'edge_extension';
    if(/(?:OPR|Opera)\//i.test(ua) || brands.some(b=>/Opera/i.test(b.brand)))return 'opera_extension';
    if(/(?:Chrome|Chromium|CriOS)\//i.test(ua) || brands.some(b=>/Chromium|Google Chrome/i.test(b.brand)))return 'chrome_extension';
    return 'unknown_extension';
  }
  function pricingFromAttribution(attribution={},nav=globalThis.navigator) {
    const url=new URL(PRICING_URL);
    url.searchParams.set('utm_source',browserSource(nav));
    url.searchParams.set('utm_medium','extension');
    url.searchParams.set('utm_campaign','sidepdf_pro');
    url.searchParams.set('utm_content',contents.has(attribution?.utm_content)?attribution.utm_content:'general_toolbar');
    return url.href;
  }
  function pricingUrl(feature='general',placement='toolbar',nav=globalThis.navigator) {
    return pricingFromAttribution({utm_content:feature+'_'+placement},nav);
  }
  function attributionFromUrl(value) {
    try {
      const url=new URL(value);
      if(url.origin!=='https://jotlayer.com' || url.pathname!=='/sidepdf/pricing')return {};
      const result={};for(const field of fields){const value=url.searchParams.get(field);if(value && /^[a-z_]{1,100}$/.test(value))result[field]=value;}
      return result;
    } catch {return {};}
  }
  globalThis.sidePDFUpgrade=Object.freeze({PRICING_URL,browserSource,pricingUrl,pricingFromAttribution,attributionFromUrl});
})();
