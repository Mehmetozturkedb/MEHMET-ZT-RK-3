/**
 * TRT Özel Sağlayıcı - Yedi Numara ve diğer TRT dizileri için
 * YouTube resmi kanallardan bölüm arar.
 */

var TMDB_API_KEY = "500330721680edb6d5f7f12ba7cd9023";
var HEADERS = {
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
  "Accept-Language": "tr-TR,tr;q=0.9,en;q=0.8"
};

// ==================== YARDIMCI FONKSİYONLAR ====================

function asciiFold(s) {
  s = String(s || "");
  try { if (typeof s.normalize === "function") s = s.normalize("NFD"); } catch (e) {}
  s = s.replace(/[\u0300-\u036f]/g, "");
  var map = { "\xE7": "c", "\u011F": "g", "\u0131": "i", "\u0130": "i", "\xF6": "o", "\u015F": "s", "\xFC": "u", "\xE2": "a", "\xEE": "i", "\xFB": "u" };
  var out = "";
  var lower = s.toLowerCase();
  for (var i = 0; i < lower.length; i++) {
    var ch = lower.charAt(i);
    out += map[ch] !== void 0 ? map[ch] : ch;
  }
  return out;
}

function cleanTitle(t) {
  return asciiFold(String(t || "")).replace(/[^a-z0-9]+/g, " ").trim();
}

function fetchText(url, opts, ms) {
  opts = opts || {};
  opts.headers = opts.headers || {};
  if (!opts.headers["User-Agent"]) opts.headers["User-Agent"] = HEADERS["User-Agent"];
  var ctrl = new AbortController();
  var timer = setTimeout(function() { ctrl.abort(); }, ms || 15000);
  opts.signal = ctrl.signal;
  return fetch(url, opts).then(function(r) {
    clearTimeout(timer);
    return r.text().catch(function() { return ""; });
  }).catch(function() { clearTimeout(timer); return ""; });
}

function fetchJson(url, opts, ms) {
  return fetchText(url, opts, ms).then(function(t) {
    if (!t) return null;
    try { return JSON.parse(t); } catch (e) { return null; }
  });
}

function resolveYouTubeMp4(ytId) {
  return new Promise(function(resolve) {
    var key = "AIzaSyAO_FJ2SlqU8Q4STEHLGCilw_Y9_11qcW8";
    fetch("https://www.youtube.com/youtubei/v1/player?key=" + key, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "User-Agent": "com.google.android.youtube/20.10.38 (Linux; U; Android 11) gzip"
      },
      body: JSON.stringify({
        context: { client: { clientName: "ANDROID", clientVersion: "20.10.38" } },
        videoId: ytId
      })
    }).then(function(r) { return r.json(); }).then(function(data) {
      if (!data || !data.streamingData) { resolve(null); return; }
      var details = data.videoDetails || {};
      var durationSec = parseInt(details.lengthSeconds || "0", 10) || 0;
      var videoTitle = details.title || null;
      if (data.streamingData.hlsManifestUrl) {
        resolve({
          url: data.streamingData.hlsManifestUrl,
          quality: "1080p", isHls: true, format: "hls",
          durationSec: durationSec, videoTitle: videoTitle,
          headers: { "User-Agent": "com.google.android.youtube/20.10.38 (Linux; U; Android 11) gzip" }
        });
        return;
      }
      if (data.streamingData.formats) {
        var formats = data.streamingData.formats.filter(function(f) {
          return f.url && (f.mimeType || "").indexOf("mp4") !== -1;
        });
        if (formats.length > 0) {
          resolve({
            url: formats[0].url,
            quality: formats[0].qualityLabel || "360p", isHls: false, format: "mp4",
            durationSec: durationSec, videoTitle: videoTitle,
            headers: { "User-Agent": "com.google.android.youtube/20.10.38 (Linux; U; Android 11) gzip" }
          });
          return;
        }
      }
      resolve(null);
    }).catch(function() { resolve(null); });
  });
}

function mkStream(url, label, format, isHls, quality, headers) {
  return {
    url: url,
    name: "TRT Özel",
    title: "\u231C TRT \u231F | " + label,
    quality: quality || "1080p",
    format: format,
    isHls: isHls,
    headers: headers || { "User-Agent": HEADERS["User-Agent"] }
  };
}

// ==================== ABSOLUTE EPISODE ====================

function computeAbsoluteEpisode(tmdbId, season, episode, title) {
  if (season <= 1) return Promise.resolve({ absEpisode: episode, title: title });

  // Yedi Numara özel kuralı
  if (String(tmdbId) === "42815" || String(tmdbId) === "tt0268868") {
    var abs = episode;
    if (season === 2) abs = episode + 39;
    else if (season === 3) abs = episode + 70;
    return Promise.resolve({ absEpisode: abs, title: "Yedi Numara" });
  }

  // Genel kural: TMDB'den önceki sezonların bölüm sayılarını topla
  var offset = 0;
  var promises = [];
  for (var s = 1; s < season; s++) {
    promises.push(
      fetchJson("https://api.themoviedb.org/3/tv/" + tmdbId + "/season/" + s + "?api_key=" + TMDB_API_KEY + "&language=tr-TR", {}, 10000)
        .then(function(sdata) {
          if (sdata && Array.isArray(sdata.episodes)) return sdata.episodes.length;
          return 0;
        }).catch(function() { return 0; })
    );
  }
  return Promise.all(promises).then(function(counts) {
    for (var i = 0; i < counts.length; i++) offset += counts[i];
    return { absEpisode: offset > 0 ? episode + offset : episode, title: title };
  });
}

// ==================== GETSTREAMS ====================

function getStreams(args) {
  var tmdbId = args && args.id ? String(args.id) : "";
  var season = args && args.season ? parseInt(args.season, 10) : 1;
  var episode = args && args.episode ? parseInt(args.episode, 10) : 1;

  // Başlık çöz
  var titlePromise;
  if (/^tt\d+$/i.test(tmdbId)) {
    titlePromise = fetchJson("https://api.themoviedb.org/3/find/" + tmdbId + "?api_key=" + TMDB_API_KEY + "&external_source=imdb_id&language=tr-TR", {}, 10000).then(function(fd) {
      if (fd && fd.tv_results && fd.tv_results[0]) return fd.tv_results[0].name || "";
      if (fd && fd.movie_results && fd.movie_results[0]) return fd.movie_results[0].title || "";
      return "";
    });
  } else if (/^\d+$/.test(tmdbId)) {
    titlePromise = fetchJson("https://api.themoviedb.org/3/tv/" + tmdbId + "?api_key=" + TMDB_API_KEY + "&language=tr-TR", {}, 10000).then(function(dres) {
      return dres ? (dres.name || "") : "";
    });
  } else {
    titlePromise = Promise.resolve(tmdbId.replace(/-/g, " "));
  }

  return titlePromise.then(function(title) {
    if (!title) return [];
    return computeAbsoluteEpisode(tmdbId, season, episode, title).then(function(res) {
      var absEpisode = res.absEpisode;
      var actualTitle = res.title || title;
      return searchYouTubeChannel(actualTitle, absEpisode);
    });
  }).catch(function() { return []; });
}

function searchYouTubeChannel(title, episodeNum) {
  // Kanal içi arama URL'si
  var queries = [
    "@YedinumaradizisiTRT/search?query=" + encodeURIComponent(episodeNum + ". Bölüm"),
    "@YedinumaradizisiTRT/search?query=" + encodeURIComponent(episodeNum + ".Bölüm"),
    "@YedinumaradizisiTRT/search?query=" + encodeURIComponent(episodeNum + " Bölüm")
  ];
  var titleFold = cleanTitle(title);
  var epBoundary = new RegExp("(?:^|[^0-9])" + parseInt(episodeNum, 10) + "(?:[^0-9]|$)");
  var seen = {};

  function tryQuery(idx) {
    if (idx >= queries.length) return Promise.resolve([]);
    var url = "https://www.youtube.com/" + queries[idx];
    return fetchText(url, { "User-Agent": HEADERS["User-Agent"] }, 10000).then(function(html) {
      if (!html) return tryQuery(idx + 1);
      var ids = [];
      var re = /"videoId":"([a-zA-Z0-9_-]{11})"/g;
      var m;
      while ((m = re.exec(html)) !== null && ids.length < 8) ids.push(m[1]);

      function tryId(j) {
        if (j >= ids.length) return tryQuery(idx + 1);
        var id = ids[j];
        if (seen[id]) return tryId(j + 1);
        seen[id] = true;
        return resolveYouTubeMp4(id).then(function(st) {
          if (!st) return tryId(j + 1);
          if (st.durationSec > 0 && st.durationSec < 900) return tryId(j + 1);
          var vtFold = cleanTitle(st.videoTitle || "");
          if (/fragman|teaser|on izleme|tanitim|jenerik/.test(vtFold)) return tryId(j + 1);
          if (vtFold.indexOf(titleFold) !== -1 && epBoundary.test(vtFold)) {
            return [mkStream(st.url, title + " EP" + episodeNum + " (YouTube)", st.format, st.isHls, st.quality || "1080p", st.headers)];
          }
          return tryId(j + 1);
        });
      }
      return tryId(0);
    });
  }

  return tryQuery(0);
}

// ==================== EXPORT ====================

if (typeof module !== "undefined" && module.exports) {
  module.exports = { getStreams: getStreams };
}
if (typeof globalThis !== "undefined") {
  globalThis.getStreams = getStreams;
}
