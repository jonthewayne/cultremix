// Temporary: 302 so the ops lane can tell when the zone Redirect Rule (301) takes over.
export default {
  fetch(request) {
    const url = new URL(request.url);
    url.protocol = "https:";
    url.hostname = "cultremix.com";
    url.port = "";
    return new Response(null, { status: 302, headers: { Location: url.toString(), "x-cr-redirect": "worker" } });
  },
};
