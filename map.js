
(function () {
  "use strict";

  // ── Colors ───────────────────────────────────────────────────────────────
  var PARTY_COLOR = { DEM: "#1f5fae", REP: "#c0282d", IND: "#7b3294", LIB: "#d6a100", GRN: "#1b8a5a",
                      AMC: "#5d6d7e", ACP: "#5d6d7e", WRI: "#8a8a8a" };
  var FALLBACK = ["#0f8b8d", "#e07a1f", "#6a4c93", "#c2185b", "#4d7c0f", "#8d6e63"];
  // Inclusive lower limits in percentage points, shared by every view.
  const LIMITS = [0, 5, 10, 20, 30, 40, 50, 60, 70, 80, 85, 90];
  const palettes = new Map([
    [PARTY_COLOR.DEM, ["#e1edfa","#c9dff7","#adcef2","#8ebbeb","#6ba5e2","#498dd5",
      "#2d73c3","#1e5ba5","#164c90","#103e7b","#082e64","#041d48"]],
    [PARTY_COLOR.REP, ["#fce5e5","#f9cdcd","#f5aeae","#ef8d8d","#e86b6b","#dc4848",
      "#c93232","#ad2222","#941919","#7d1212","#650b0b","#480505"]]
  ]);
  function palette(color) {
    if (!palettes.has(color)) {
      palettes.set(color, LIMITS.map((_, i) => {
        if (i <= 8) return mix(color, (8 - i) / 9);
        return color.replace(/[0-9a-f]{2}/gi, hex =>
          Math.round(parseInt(hex, 16) * (1 - (i - 8) * 0.16)).toString(16).padStart(2, "0"));
      }));
    }
    return palettes.get(color);
  }
  var NO_VOTES = "#cfd2d8";
  const COUNTY_HIGHLIGHT = "#ffff00";

  function mix(hex, t) {
    var n = parseInt(hex.slice(1), 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255;
    r = Math.round(r + (255 - r) * t); g = Math.round(g + (255 - g) * t); b = Math.round(b + (255 - b) * t);
    return "#" + ((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1);
  }
  function binOf(margin) {
    let i = 0;
    while (i + 1 < LIMITS.length && margin >= LIMITS[i + 1] / 100) i++;
    return i;
  }

  // ── State ────────────────────────────────────────────────────────────────
  var DATA = {}, contest = null, candColor = [], pinned = null, layer = null;
  var activeCounties = {}, byId = {}, piecesByOffice = {}, outline = {};
  var fmt = new Intl.NumberFormat("en-US");
  var pct = function (x) { return (100 * x).toFixed(1) + "%"; };
  var esc = function (s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); };

  // Precincts are drawn on a canvas. Safari stutters zooming an SVG of 4,500+ precincts (it
  // rebuilds every shape after each step); with a canvas the map redraws once per zoom.
  // Edges follow the March map: each precinct's edge is its own fill color, so boundaries
  // show only where neighboring shades differ, and the edge closes hairline seams.
  // Wheel and trackpad zoom is continuous (see smoothZoom below), not Leaflet's stepped zoom.
  var map = L.map("map", { preferCanvas: true, fadeAnimation: false, zoomSnap: 0, zoomDelta: 0.5, minZoom: 4, zoomControl:false, maxZoom: 17,
                           scrollWheelZoom: false }).setView([40,-89],6); L.control.zoom({position:"topright"}).addTo(map);
  var towns=window.illinoisTowns, selectedTown=null, townOutline=null;
  const local=window.localResults, placesByUnit=new Map();
  const wards=new Map();
  for (const [name,weights] of Object.entries(local.areas)) {
    if (name.startsWith("Chicago Ward ")) continue;
    for (const key of Object.keys(weights)) {
      if (!placesByUnit.has(key)) placesByUnit.set(key,[]);
      placesByUnit.get(key).push(name);
    }
  }
  let placeShapes;
  readSection("local-places").then(geo=>{placeShapes=geo;}).catch(console.warn);
  var search=document.getElementById('townSearch'), matches=document.getElementById('townMatches');
  var clearTown=document.getElementById('townClear'), opacity=document.getElementById('colorOpacity');
  var townPane=map.createPane('townBoundary');
  townPane.style.cssText='z-index:453;pointer-events:none';
  const selectedBorder = {color:"#ff0000",weight:3,dashArray:"6 4",fill:false,opacity:0.9};
  var townRenderer=L.svg({pane:'townBoundary'});
  let townRequest=0, raceRequest=0;
  async function fitTown(t){
    const ticket=++townRequest;
    if(t.ward && !townData.areas[t.n]){
      townData.areas[t.n]=Object.fromEntries(Object.keys(local.areas[t.n]).map(k=>[k,[1,null]]));
    }
    if(!t.geometry){
      const group=await loadSection("town-"+t.bucket);
      if(!group || ticket!==townRequest)return;
      for(const town of towns){
        if(town.bucket===t.bucket)[town.geometry,townData.areas[town.n]]=group[town.n];
      }
    }
    resetTown();
    selectedTown=t;
    document.getElementById('focusCounty').value='';
    search.value=t.n;
    clearTown.hidden=false;
    if(innerWidth<=640)document.getElementById('controls').classList.add('collapsed');
    townOutline=L.geoJSON(t.geometry,{renderer:townRenderer,pane:'townBoundary',interactive:false,
      smoothFactor:0,style:selectedBorder}).addTo(map);
    clearHover();
    selectContest(contest.id,false);
    frame(townOutline.getBounds());
    search.blur();
  }
  function resetTown(){
    ++townRequest;
    if(townOutline)map.removeLayer(townOutline);
    townOutline=selectedTown=null;
    clearTown.hidden=true;
    search.value='';
    matches.hidden=true;
  }
  clearTown.onclick=function(){resetTown();selectContest(contest.id,true)};
  function normalize(n){return n.toLowerCase().replace(/\bsaint\b/g,'st').replace(/\bmt\b/g,'mount').replace(/[^a-z0-9]/g,'')}
  var alphabet=towns.slice().sort((a,b)=>a.n.localeCompare(b.n));
  function suggest(){
    var q=normalize(search.value);
    matches.replaceChildren();
    var choices=alphabet.concat([...wards.values()]).filter(t=>normalize(t.n).includes(q));
    if(q)choices.sort((a,b)=>normalize(a.n).indexOf(q)-normalize(b.n).indexOf(q) || (a.ward||0)-(b.ward||0));
    choices.forEach(t=>{
      var b=document.createElement('button');b.type='button';b.textContent=t.n;
      b.onclick=()=>fitTown(t);matches.append(b);
    });
    if(!choices.length)matches.textContent='No matching place or ward';
    matches.hidden=false;
    matches.scrollTop=0;
  }
  search.onfocus=function(){search.select();suggest()};
  search.oninput=suggest;
  document.getElementById('townPicker').addEventListener('focusout',e=>{
    if(e.relatedTarget && !e.currentTarget.contains(e.relatedTarget))dismiss();
  });
  search.onkeydown=function(e){
    if(e.key==='Enter'&&matches.firstElementChild){e.preventDefault();matches.firstElementChild.click()}
    if(e.key==='ArrowDown'&&matches.firstElementChild){e.preventDefault();matches.firstElementChild.focus()}
  };
  matches.onkeydown=function(e){
    if(e.key==='ArrowDown'||e.key==='ArrowUp'){
      e.preventDefault();
      var next=e.key==='ArrowDown'?e.target.nextElementSibling:e.target.previousElementSibling;
      if(next)next.focus();else if(e.key==='ArrowUp')search.focus();
    }
  };
  function dismiss(){matches.hidden=true;search.value=selectedTown?selectedTown.n:''}
  document.addEventListener('pointerdown',e=>{if(!e.target.closest('#townPicker'))dismiss()});
  document.getElementById('townPicker').onkeydown=function(e){if(e.key==='Escape'){search.blur();dismiss()}};
  var precinctPane=map.createPane('precinctColors');
  precinctPane.style.zIndex=401;
  // Blend the entire precinct canvas once, preserving dark street names beneath it.
  precinctPane.style.mixBlendMode='multiply';
  map.getPane('tilePane').style.filter='grayscale(95%) contrast(1.15)';
  function updateOpacity(){
    var value=+opacity.value;
    precinctPane.style.opacity=value/100;
    document.getElementById('opacityValue').textContent=value+'%';
  }
  opacity.oninput=updateOpacity;updateOpacity();

  var renderer = L.canvas({ pane:"precinctColors", padding: 0.1, tolerance: 2 });

  // ── Continuous zoom ──────────────────────────────────────────────────────
  // Leaflet zooms by wheel and trackpad in animated steps. This follows the gesture instead.
  // During a gesture the whole map (basemap, precincts, outlines, labels) is scaled as one
  // piece with a CSS transform around the point under the cursor, so nothing is re-laid out
  // and nothing jitters. When the gesture stops, the map is set to the final zoom once and
  // redraws sharp. Safari reports trackpad pinches as gesture events, not wheel events, so
  // those are handled too.
  (function smoothZoom() {
    var el = map.getContainer(), pane = map.getPane("mapPane");
    var active = false, z0 = 0, cur = 0, target = 0, focus = null, pos0 = null,
        frame = null, idle = null, gestureStart = null;
    function clamp(z) { return Math.max(map.getMinZoom(), Math.min(map.getMaxZoom(), z)); }
    function begin(clientX, clientY) {
      if (active) return;
      var r = el.getBoundingClientRect();
      active = true; map.stop();
      z0 = cur = target = map.getZoom();
      focus = L.point(clientX - r.left, clientY - r.top);
      pos0 = L.DomUtil.getPosition(pane);
      pane.style.transformOrigin = "0 0";
    }
    function draw() {
      // scale s around the focus point: screen(p) = T + s*p, with the focus point fixed
      var s = Math.pow(2, cur - z0);
      L.DomUtil.setTransform(pane, pos0.multiplyBy(s).add(focus.multiplyBy(1 - s)), s);
    }
    function step() {
      frame = null;
      cur += (target - cur) * 0.3;
      if (Math.abs(target - cur) < 0.003) cur = target;
      draw();
      if (cur !== target) frame = L.Util.requestAnimFrame(step);
      else if (!idle) end();
    }
    function nudge() {
      if (!frame) frame = L.Util.requestAnimFrame(step);
      clearTimeout(idle);
      idle = setTimeout(function () { idle = null; if (!frame) end(); }, 160);
    }
    function end() {
      if (!active) return;
      active = false;
      L.DomUtil.setPosition(pane, pos0);  // undo the scale, then apply the real zoom once
      if (Math.abs(cur - z0) > 0.001) map.setZoomAround(focus, cur, { animate: false });
    }

    el.addEventListener("wheel", function (e) {
      e.preventDefault();
      begin(e.clientX, e.clientY);
      var dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaMode === 2 ? e.deltaY * 400 : e.deltaY;
      // ctrlKey marks a trackpad pinch in Chrome/Firefox; pinches send small deltas, so scale up
      target = clamp(target - dy * (e.ctrlKey ? 0.012 : 0.004));
      nudge();
    }, { passive: false });

    el.addEventListener("gesturestart", function (e) {
      e.preventDefault(); begin(e.clientX, e.clientY); gestureStart = target;
    });
    el.addEventListener("gesturechange", function (e) {
      e.preventDefault();
      if (gestureStart === null) return;
      target = clamp(gestureStart + Math.log2(e.scale));
      nudge();
    });
    el.addEventListener("gestureend", function (e) { e.preventDefault(); gestureStart = null; });
  })();
  function edgeWeight() { return map.getZoom() > 12 ? 1.5 : 1; }  // as on the March map
  // Esri light gray canvas (CARTO's basemaps now require an API key)
  const credit='&copy; Esri, HERE, Garmin, <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>';
  // One grid avoids a gap between separate minZoom/maxZoom layers at fractional zoom.
  // The custom wheel handler ends with a nonanimated view reset. Keep loaded
  // parent/child tiles so Leaflet can scale and prune them as replacements arrive.
  const StreetTiles = L.TileLayer.extend({
    getEvents() {
      const events = L.TileLayer.prototype.getEvents.call(this);
      delete events.viewprereset;
      return events;
    },
    getTileUrl({x,y,z}) {
      const service = z < 15 ? "Canvas/World_Light_Gray_Base" : "World_Street_Map";
      return "https://server.arcgisonline.com/ArcGIS/rest/services/" + service +
        "/MapServer/tile/" + z + "/" + y + "/" + x;
    }
  });
  new StreetTiles("", {maxZoom:19, attribution:credit}).addTo(map);
  map.createPane("outlines"); map.getPane("outlines").style.zIndex = 450; map.getPane("outlines").style.pointerEvents = "none";
  map.createPane("labels"); map.getPane("labels").style.zIndex = 460; map.getPane("labels").style.pointerEvents = "none";
  // Place names are drawn as text from our municipality data (not label tiles, which blur when
  // the map sits between zoom levels). Bigger places appear first; smaller ones as you zoom in.
  var placeLayer = L.layerGroup().addTo(map), placeMarkers = [];
  function buildPlaces(places) {
    places.forEach(function (p) {
      var big = p.n === "Chicago";
      placeMarkers.push({ room:p.room, a: p.a, name: p.n, m: L.marker([p.lat, p.lng], { pane: "labels", interactive: true, title:p.n, keyboard: false,
        icon: L.divIcon({ className: "place" + (big ? " big" : ""), html: "<span>" + esc(p.n) + "</span>", iconSize: null }) }).on("click",function(){fitTown(p)}) });
    });
    map.on("moveend", updatePlaces); updatePlaces();
  }
  let districtBoxes = [];
  function updatePlaces() {
    // Larger places first (placeMarkers is sorted by area); skip a label that would overlap one
    // already placed, estimating each label's box from its length.
    var z = map.getZoom(), min = z < 9.75 ? 60 : z < 10.75 ? 20 : z < 11.75 ? 6 : 0;
    var bounds = map.getBounds().pad(0.2), boxes = districtBoxes.map(({marker,width}) => {
      const {x,y} = map.latLngToContainerPoint(marker.getLatLng());
      return [x-width/2-2,y-9,x+width/2+2,y+9];
    });
    placeMarkers.forEach(function (p) {
      var on = p.room*256*Math.pow(2,z)/360 >= Math.max(p.name.length*7+6,p.name.length*8+8) && z < 14.5 && (z>=9.75 || p.a>=(z<7?220:z<8?95:40)) && p.a >= min && bounds.contains(p.m.getLatLng());
      if (on) {
        var pt = map.latLngToContainerPoint(p.m.getLatLng()), name = p.m.options.icon.options.html;
        var w = (name.length - 13) * 6.4 + 8, h = 16;  // minus the <span></span> wrapper
        var box = [pt.x - w / 2, pt.y - h / 2, pt.x + w / 2, pt.y + h / 2];
        on = !boxes.some(function (b) { return box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1]; });
        if (on) boxes.push(box);
      }
      var has = placeLayer.hasLayer(p.m);
      if (on && !has) placeLayer.addLayer(p.m); else if (!on && has) placeLayer.removeLayer(p.m);
    });
  }

  Promise.resolve(window.returnsData).then(function(d){
    window.returnsData=null;
    DATA.precincts = d[0].features; DATA.results = d[4]; DATA.boundaries = d[5];
    piecesByOffice = { cd: d[1].features, sd: d[2].features, hd: d[3].features };
    DATA.precincts.forEach(function (f) { byId[f.properties.id] = f; });
    ["cd", "sd", "hd"].forEach(function (o) { piecesByOffice[o].forEach(function (f) { byId[f.properties.id] = f; }); });
    DATA.contestById = {};
    DATA.results.contests.forEach(function (c) { DATA.contestById[c.id] = c; });
    buildAllDistrictViews();
    DATA.results.counties.forEach(function (c) { activeCounties[c.id] = true; });
    buildControls(); buildOutlines(); buildPlaces(towns);
    document.getElementById("loading").style.display = "none";
    selectContest(fromHash() || "statewide-governor-lieutenant-governor", true);
  }).catch(function (e) {
    document.getElementById("loading").textContent = "Could not load results: " + e.message;
  });

  // ── Controls ─────────────────────────────────────────────────────────────
  var SHORT = { "Governor & Lieutenant Governor, Illinois": "Governor", "Senator, U.S.": "U.S. Senate",
    "Attorney General, State of Illinois": "Attorney General", "Secretary of State, State of Illinois": "Secretary of State",
    "Comptroller, State of Illinois": "Comptroller", "Treasurer, State of Illinois": "Treasurer" };
  var OFFICE_LABEL = { cd: "U.S. House", sd: "State Senate", hd: "State House" };

  // "All districts" views: every district of one office on one map. Each shape keeps its own
  // district's result ("cell" = that contest and its row). A shape is a precinct piece for a
  // split precinct, so keys rarely repeat across districts; if one does (a reported sliver with
  // no piece), the district with more votes there wins the shape.
  function buildAllDistrictViews() {
    ["cd", "sd", "hd"].forEach(function (o) {
      var parts = DATA.results.contests.filter(function (c) { return c.office === o; });
      var all = { id: o + "-all", office: o, all: true, district: null, name: OFFICE_LABEL[o] + ", all districts",
                  parts: parts, cells: {} };
      parts.forEach(function (c) {
        Object.keys(c.rows).forEach(function (k) {
          var r = c.rows[k], t = 0;
          for (var j = 1; j < r.length; j++) t += r[j];
          var prev = all.cells[k];
          if (!prev || t > prev.t) all.cells[k] = { c: c, r: r, t: t };
        });
      });
      DATA.contestById[all.id] = all;
    });
  }
  function keysOf(c) { return Object.keys(c.all ? c.cells : c.rows); }
  function cellOf(c, key) { return c.all ? c.cells[key] : { c: c, r: c.rows[key] }; }

  // One color per candidate: the party color, given to the party's top vote-getter in the
  // race; a second candidate of the same party (or of an unlisted party) gets a fallback hue.
  function colorsFor(c) {
    if (c._colors) return c._colors;
    var votes = c.cands.map(function (x, j) {
      return Object.keys(c.byCounty).reduce(function (s, k) { return s + c.byCounty[k][j]; }, 0);
    });
    var byVotes = c.cands.map(function (x, j) { return j; }).sort(function (a, b) { return votes[b] - votes[a]; });
    var taken = {}, used = 0, colors = new Array(c.cands.length);
    byVotes.forEach(function (j) {
      var p = c.cands[j].party, color = PARTY_COLOR[p];
      if (!color || (taken[p] && p !== "WRI")) color = FALLBACK[used++ % FALLBACK.length];
      taken[p] = true;
      colors[j] = color;
    });
    return (c._colors = colors);
  }

  function singleCounty() {
    const checked = DATA.results.counties.filter(c => activeCounties[c.id]);
    return checked.length === 1 ? checked[0] : null;
  }
  function buildControls() {
    ["cd", "sd", "hd"].forEach(function (o) {
      var opt = document.createElement("option");
      opt.value = o + "-all"; opt.textContent = "All districts";
      document.getElementById("sel-" + o).appendChild(opt);
    });
    var sw = document.getElementById("statewide");
    DATA.results.contests.forEach(function (c) {
      if (c.office === "statewide") {
        var b = document.createElement("button");
        b.className = "btn"; b.textContent = SHORT[c.name] || c.name; b.dataset.id = c.id;
        b.onclick = function () { selectContest(c.id, true); };
        sw.appendChild(b);
      } else {
        var o = document.createElement("option");
        o.value = c.id; o.textContent = "District " + c.district;
        document.getElementById("sel-" + c.office).appendChild(o);
      }
    });
    ["cd", "sd", "hd"].forEach(function (o) {
      document.getElementById("sel-" + o).onchange = function (e) { if (e.target.value) selectContest(e.target.value, true); };
    });
    var box = document.getElementById("counties"), allLink = document.getElementById("all-counties");
    var focus=document.getElementById("focusCounty");
    DATA.results.counties.forEach(function(c){focus.add(new Option(c.label,c.id))});
    document.getElementById("zoom-illinois").onclick = function () {
      if (innerWidth <= 640) document.getElementById("controls").classList.add("collapsed");
      clearHover();
      frame(outline.counties.getBounds());
    };
    focus.onchange = function () {
      const id = focus.value;
      box.querySelectorAll("input").forEach(i => {
        i.checked = activeCounties[i.dataset.c] = !id || i.dataset.c === id;
      });
      countiesChanged();
      if (innerWidth <= 640) document.getElementById("controls").classList.add("collapsed");
      const bounds = L.latLngBounds([]);
      outline.counties.eachLayer(l => {
        if (!id || l.feature.properties.n === id) bounds.extend(l.getBounds());
      });
      frame(bounds);
    };
    var CHECKBOX_LABEL = { suburban_cook: "Cook (Suburban)" };  // March's wording
    function countiesChanged() {
      resetTown();
      focus.value = singleCounty()?.id || "";
      // As on March: "Deselect all" while any county is checked, "Select all" when none are
      allLink.textContent = DATA.results.counties.some(function (c) { return activeCounties[c.id]; }) ? "Deselect all" : "Select all";
      selectContest(contest.id, false);
    }
    DATA.results.counties.forEach(function (c) {
      var l = document.createElement("label");
      l.innerHTML = '<input type="checkbox" checked data-c="' + c.id + '"> ' + esc(CHECKBOX_LABEL[c.id] || c.label);
      l.querySelector("input").onchange = function (e) { activeCounties[c.id] = e.target.checked; countiesChanged(); };
      box.appendChild(l);
    });
    allLink.onclick = function () {
      var on = !DATA.results.counties.some(function (c) { return activeCounties[c.id]; });
      box.querySelectorAll("input").forEach(function (i) { i.checked = on; activeCounties[i.dataset.c] = on; });
      countiesChanged();
    };
    ["ov-munis", "ov-wards", "ov-cas", "ov-chicago"].forEach(function (id) {
      document.getElementById(id).onchange = updateOutlines;
    });
    document.getElementById("toggle").onclick = function () {
      document.getElementById("controls").classList.toggle("collapsed");
    };
    if (window.innerWidth <= 640) document.getElementById("controls").classList.add("collapsed");
    window.addEventListener("hashchange", function () { var id = fromHash(); if (id && (!contest || id !== contest.id)) selectContest(id, true); });
  }

  function fromHash() { var h = decodeURIComponent(location.hash.slice(1)); return DATA.contestById && DATA.contestById[h] ? h : null; }

  // ── Outlines ─────────────────────────────────────────────────────────────
  // ── Outlines and their labels, following the March map ────────────────────
  // County borders: always (dashed; thinner while that county is deselected), except in the
  // all-congressional-districts view. Chicago outline: its own toggle, on by default.
  // District lines: only the selected district's, in red ("All districts" views: every line).
  // Community areas and wards: toggles, off by default; only those touching the
  // selected race are outlined, and their names appear from zoom 12.
  var outlineRenderer = null;
  function lineLayer(fc, style) {
    // Outlines get their own canvas in the outlines pane, so they always draw above precincts
    outlineRenderer = outlineRenderer || L.canvas({ pane: "outlines", padding: 0.1 });
    return L.geoJSON(fc, { pane: "outlines", renderer: outlineRenderer, smoothFactor: 0, interactive: false,
      style: typeof style === "function" ? style : function () { return style; } });
  }
  var OFF = { weight: 0, opacity: 0, fill: false };
  var COUNTY_OF_BORDER={}, COUNTY_NAMES=[];
  var anyOn = function (ids) { return ids.some(function (id) { return activeCounties[id]; }); };
  var labelMarkers = { wards: {}, cas: {}, counties: [], cd: [] }, inRace = { wards: {}, cas: {} };

  function labelMarker(latlng, text, cls) {
    return L.marker(latlng, { pane: "labels", interactive: false, keyboard: false,
      icon: L.divIcon({ className: cls, html: "<span>" + esc(text) + "</span>", iconSize: null }) });
  }
  function buildOutlines() {
    var b = DATA.boundaries;
    DATA.results.counties.forEach(function(c){
      COUNTY_OF_BORDER[c.id]=[c.id];
      COUNTY_NAMES.push({name:c.label,at:c.at,c:[c.id]});
    });
    map.createPane("countyLabels"); map.getPane("countyLabels").style.zIndex = 455;
    map.getPane("countyLabels").style.pointerEvents = "none";
    // The Chicago city outline is its own layer so it follows only its toggle, in every view
    var cityOnly = { type: "FeatureCollection", features: b.counties.features.filter(function (f) { return f.properties.faint; }) };
    var countiesOnly = { type: "FeatureCollection", features: b.counties.features.filter(function (f) { return !f.properties.faint; }) };
    // One transparent target per county avoids flicker across precinct boundaries.
    map.createPane("countyHover").style.zIndex = 452;
    countyLayer = L.geoJSON(countiesOnly, {
      pane:"countyHover", renderer:L.svg({pane:"countyHover"}),
      style:{color:COUNTY_HIGHLIGHT,weight:2,opacity:0,fill:true,fillOpacity:0},
      onEachFeature(f,l) {
        const id = f.properties.n;
        bindResults(l, isPinned => showCountyInfo(id, isPinned), true);
      }
    });
    outline.chicago = lineLayer(cityOnly, chicagoBorder);
    outline.counties = lineLayer(countiesOnly, function (f) {
      // Each border line is drawn once and lists the counties on either side of it (built in
      // build_web_data.py); it's drawn bold while any of them is selected, as on March
      var on = (f.properties.cs || [f.properties.n]).some(function (n) { return anyOn(COUNTY_OF_BORDER[n] || []); });
      return { color: "#1a1a2e", weight: on ? 0.8 : 0.4, opacity: on ? 0.52 : 0.18, fill: false };
    }).addTo(map);
    // Draw every available town independently of the selected race or town.
    map.createPane("municipalBorders").style.cssText = "z-index:451;pointer-events:none";
    outline.cas = lineLayer(b.communityAreas, function (f) {
      return inRace.cas[f.properties.n] ? { color: "#8b4513", weight: 1.5, opacity: 0.6, fill: false } : OFF;
    });
    outline.wards = lineLayer(b.wards, function (f) {
      return inRace.wards[f.properties.n] && selectedTown?.ward!==+f.properties.n ? { color: "#8b4513", weight: 1.5, opacity: 0.6, fill: false } : OFF;
    });
    outline.cd = lineLayer(b.cd, { color: "#1a1a2e", weight: 1.5, opacity: 0.7, fill: false });
    outline.sd = lineLayer(b.sd, { color: "#1a1a2e", weight: 1.5, opacity: 0.7, fill: false });
    outline.hd = lineLayer(b.hd, { color: "#1a1a2e", weight: 1.5, opacity: 0.7, fill: false });
    // Municipal boundaries share the regular clickable place names.
    b.wards.features.forEach(function (f) {
      const ward=+f.properties.n, area={n:"Chicago Ward "+ward,ward,geometry:f.geometry};
      wards.set(ward,area);
      if(f.properties.label_lat==null)return;
      const marker=labelMarker([f.properties.label_lat,f.properties.label_lon],"Ward "+ward,"muni-label ward-link");
      marker.options.interactive=true;
      marker.on("click",()=>fitTown(area));
      labelMarkers.wards[ward]=marker;
    });
    outline.cas.eachLayer(function (l) {
      labelMarkers.cas[l.feature.properties.n] = labelMarker(l.getBounds().getCenter(), l.feature.properties.n, "muni-label");
    });
    // Interior centers of the full Illinois district polygons (polylabel in
    // local Mercator scale). Last column is clearance in longitude degrees.
    [
      [1, 41.29638, -87.96644, 0.12380],
      [2, 40.78512, -88.01545, 0.48971],
      [3, 41.87023, -88.20135, 0.06113],
      [4, 41.81432, -87.72136, 0.04528],
      [5, 42.16142, -88.13083, 0.06853],
      [6, 41.67179, -87.82597, 0.08687],
      [7, 41.86667, -87.88448, 0.03386],
      [8, 41.99567, -88.06189, 0.08303],
      [9, 42.19747, -88.25865, 0.05904],
      [10, 42.37868, -87.97935, 0.15675],
      [11, 42.19416, -88.63165, 0.17976],
      [12, 38.11552, -88.88385, 0.83100],
      [13, 39.17460, -89.92331, 0.22302],
      [14, 41.63107, -88.68846, 0.25016],
      [15, 39.91643, -90.61431, 0.69144],
      [16, 40.85885, -89.12985, 0.44578],
      [17, 41.79095, -89.90676, 0.27531]
    ].forEach(([district, lat, lng, clearance]) => {
      const m = labelMarker([lat,lng], "CD " + district, "district-label");
      m._district = district;
      m.clearance = clearance;
      labelMarkers.cd.push(m);
    });
    COUNTY_NAMES.forEach(function (d) {
      var m = L.marker(d.at, { pane: "countyLabels", interactive: false, keyboard: false,
        icon: L.divIcon({ className: "county-label", html: "<span>" + esc(d.name) + "</span>", iconSize: [0, 0], iconAnchor: [0, 0] }) }).addTo(map);
      m._counties = d.c; labelMarkers.counties.push(m);
    });
    map.on("zoomend", updateLabels);
  }

  // Which wards and community areas have precincts in the selected race
  function refreshInRace() {
    inRace = { wards: {}, cas: {} };
    if (!contest) return;
    keysOf(mapContest()).forEach(function (key) {
      var f = byId[key]; if (!f) return;
      var p = f.properties.p ? byId[f.properties.p].properties : f.properties;
      if (p.n.startsWith("City of Chicago")) {
        var w = /Ward (\d+) Precinct/.exec(p.n);
        if (w) inRace.wards[String(+w[1])] = true;
        if (p.ca) inRace.cas[p.ca] = true;
      }
    });
  }

  function updateLabels() {
    var z = map.getZoom(), near = z >= 12;
    var groups = { wards: "ov-wards", cas: "ov-cas" };
    Object.keys(groups).forEach(function (g) {
      var on = document.getElementById(groups[g]).checked;
      Object.keys(labelMarkers[g]).forEach(function (name) {
        var m = labelMarkers[g][name], show = on && near && inRace[g][name];
        if (show && !map.hasLayer(m)) m.addTo(map); else if (!show && map.hasLayer(m)) map.removeLayer(m);
      });
    });
    // District numbers in the U.S. House all-districts view (districts with results only);
    // county names give way there, as county borders do
    var cdAll = !!(contest && contest.id === "cd-all"), withResults = {};
    if (cdAll) mapContest().parts.forEach(function (c) { withResults[c.district] = true; });
    districtBoxes = [];
    labelMarkers.cd.forEach(function (m) {
      const radius = m.clearance * map.options.crs.scale(z) / 360;
      const full = radius >= 24;
      const width = full ? 46 : m._district >= 10 ? 18 : 11;
      const show = cdAll && withResults[m._district] && radius >= Math.max(width/2, 7);
      if (!show) { m.remove(); return; }
      if (!map.hasLayer(m)) m.addTo(map);
      const span = m.getElement().querySelector("span");
      span.textContent = (full ? "CD " : "") + m._district;
      span.style.fontSize = full ? "13px" : "11px";
      districtBoxes.push({marker:m,width});
    });
    updatePlaces();
    var countyShow = !cdAll && z >= 8 && z < 12, size = z <= 9 ? 11 : z <= 10 ? 13 : 15;
    labelMarkers.counties.forEach(function (m) {
      var el = m.getElement(); if (!el) return;
      el.style.display = countyShow ? "" : "none";
      el.style.opacity = anyOn(m._counties) ? "1" : "0.65";
      el.querySelector("span").style.fontSize = size + "px";
    });
  }

  map.createPane("selectedBoundary");
  map.getPane("selectedBoundary").style.cssText="z-index:454;pointer-events:none";
  var selectedRenderer=L.svg({pane:"selectedBoundary",padding:0.15});
  const chicagoBorder = {color:"#8b4513",weight:2.5,opacity:0.7,dashArray:"8,4",fill:false};
  const solidBorder = {color:"#251441",weight:2,opacity:0.9,dashArray:null,fill:false};
  const overlayTowns = new Set();
  let pendingLines = false;
  async function updateMunicipalBorders(show) {
    const toggle = document.getElementById("ov-munis");
    const chicago = document.getElementById("ov-chicago").checked;
    const selected = selectedTown && selectedTown.n;
    const active = toggle.checked && !!outline.munis;
    // Each edge has one style, even where two towns and the Chicago toggle meet.
    show(outline.chicago, chicago && !active && selected !== "Chicago");
    if (townOutline) show(townOutline, !active || !overlayTowns.has(selected));
    if (outline.munis) {
      show(outline.munis, active);
      if (active) outline.munis.setStyle(function (f) {
        const owners = f.properties.towns;
        if (owners.includes(selected)) return selectedBorder;
        return chicago && owners.includes("Chicago") ? chicagoBorder : solidBorder;
      });
    } else if (toggle.checked && !pendingLines) {
      pendingLines = true;
      const data = await loadSection("municipal-lines");
      pendingLines = false;
      if (!data) { toggle.checked = false; return; }
      data.features.forEach(f => f.properties.towns.forEach(n => overlayTowns.add(n)));
      outline.munis = L.geoJSON(data, {
        pane:"municipalBorders",renderer:L.svg({pane:"municipalBorders"}),
        interactive:false,smoothFactor:0,style:solidBorder
      });
      updateMunicipalBorders(show);
    }
  }
  function updateOutlines() {
    var show = function (l, on) { if (on && !map.hasLayer(l)) l.addTo(map); if (!on && map.hasLayer(l)) map.removeLayer(l); };
    refreshInRace();
    // "All districts" views draw every line of that office; a single district only its own, red
    ["cd", "sd", "hd"].forEach(function (o) { show(outline[o], !!(contest && contest.all && contest.office === o)); });
    var selId = contest && !contest.all && contest.district != null ? contest.id : null;
    if (outline.selectedId !== selId) {
      if (outline.selected) { map.removeLayer(outline.selected); outline.selected = null; }
      if (selId) {
        var mine = DATA.boundaries[contest.office].features.filter(function (f) { return +f.properties.n === contest.district; });
        outline.selected=L.geoJSON(mine, {
          pane:"selectedBoundary", renderer:selectedRenderer, interactive:false, smoothFactor:0,
          style:{color:"#d32f2f",weight:2.5,opacity:0.9,fill:false}
        }).addTo(map);
      }
      outline.selectedId = selId;
    }
    // County lines everywhere except the all-congressional-districts view; the Chicago outline
    // follows its toggle in every view
    show(outline.counties, !(contest && contest.id === "cd-all"));
    outline.counties.setStyle(outline.counties.options.style);
    updateMunicipalBorders(show);
    var toggled = { wards: "ov-wards", cas: "ov-cas" };
    Object.keys(toggled).forEach(function (g) {
      var on = document.getElementById(toggled[g]).checked;
      show(outline[g], on);
      if (on) outline[g].setStyle(outline[g].options.style);
    });
    updateLabels();
  }

  // ── Contest selection and drawing ────────────────────────────────────────
  var townData=window.townData;
  // Town selections narrow the upper-right results only. Wards retain their filter.
  function mapContest() {
    return selectedTown && !selectedTown.ward ? DATA.contestById[contest.id] : contest;
  }
  function localContest(c){
    if(!selectedTown)return c;
    const weights=townData.areas[selectedTown.n];
    if(c.all){
      const parts=c.parts.map(localContest).filter(x=>x.counties.length);
      const cells={};
      for(const part of parts)for(const [k,r] of Object.entries(part.rows)){
        if(!cells[k]||cells[k].r[0]<r[0])cells[k]={c:part,r:r};
      }
      return {...c,parts,cells,partial:parts.reduce((n,x)=>n+x.partial,0)};
    }
    const rows={}, totals=c.cands.map(()=>0);
    let partial=0;
    for(const [k,row] of Object.entries(c.rows)){
      const entry=weights[k];
      if(!entry)continue;
      const fraction=entry[0];
      if(fraction<1)partial++;
      rows[k]=row.map(v=>v*fraction);
      totals.forEach((_,i)=>totals[i]+=rows[k][i+1]);
    }
    const rounded=totals.map(Math.round);
    return {...c,rows,partial,unmapped:{},counties:Object.keys(rows).length?['town']:[],
      byCounty:{town:rounded},_colors:colorsFor(c)};
  }
  function localTurnout(name) {
    if (name==="Chicago") return turnoutLine(local.city,"Citywide ");
    return turnoutLine(aggregateTurnout(local.units,local.areas[name]));
  }
  function townSummary(){
    const box=document.getElementById('selectedResults');
    box.replaceChildren();
    box.hidden = !selectedTown;
    if (!selectedTown) { hideInfo(); return; }
    renderResults(contest,box,true);
    const info=document.getElementById('info');
    info.style.display='block';
    info.scrollTop=0;
    const n=selectedTown.n;
    const direct=townData.direct.includes(n);
    const keys=keysOf(contest);
    let note=selectedTown.ward?'Ward precinct results':direct?'City-reported precincts':contest.partial?
      'Population estimate · '+contest.partial+' partial precinct result'+(contest.partial===1?'':'s'):'Whole precinct results';
    const total=contest.all?contest.parts.reduce((s,c)=>s+c.byCounty.town.reduce((a,b)=>a+b,0),0):
      contest.byCounty.town.reduce((a,b)=>a+b,0);
    if(!keys.length||!total){
      box.innerHTML='<h2>'+esc(title(contest))+'</h2><div class="note">No mapped votes for this race in '+esc(n)+'. Choose another district or a statewide race.</div>';
      note='No results';
    }
    box.classList.toggle('estimated',!!contest.partial);box.insertAdjacentHTML('afterbegin','<div class="local-title">'+esc(n)+'</div><div class="local-note">'+note+
      (total?' · '+fmt.format(total)+' votes':'')+'</div>'+localTurnout(n));
  }

  const loadedOffices=new Set(["statewide"]);
  async function selectContest(id, zoom) {
    const ticket=++raceRequest;
    const office=DATA.contestById[id]?.office;
    if(!office)return;
    if(!loadedOffices.has(office)){
      const section=await loadSection(office);
      if(!section || ticket!==raceRequest)return;
      piecesByOffice[office]=section[0];
      for(const f of section[0])byId[f.properties.id]=f;
      if(office==="hd"){
        DATA.boundaries.hd=section[1];
        outline.hd.addData(section[1]);
      }
      loadedOffices.add(office);
    }
    if(innerWidth<=640)document.getElementById("controls").classList.add("collapsed");
    document.getElementById("focusCounty").value = selectedTown ? "" : singleCounty()?.id || "";
    if(!DATA.contestById[id])return; contest = localContest(DATA.contestById[id]);
    if (!contest) return;
    if (location.hash.slice(1) !== id) {try{history.replaceState(null, "", "#" + id)}catch(e){location.hash=id}}
    document.querySelectorAll("#statewide .btn").forEach(function (b) { b.classList.toggle("active", b.dataset.id === id); });
    ["cd", "sd", "hd"].forEach(function (o) {
      var s = document.getElementById("sel-" + o);
      s.value = contest.office === o ? id : ""; s.classList.toggle("active", contest.office === o);
    });
    candColor = contest.all ? [] : colorsFor(contest);
    pinned = null; hideInfo();
    render(zoom && !selectedTown);
    updateOutlines();
  }

  // -> { best: candidate index, margin } for a row [ballots, votes...], or null with no votes
  function leaderOf(row) {
    var best = -1, second = -1, total = 0;
    for (var j = 1; j < row.length; j++) {
      total += row[j];
      if (best < 0 || row[j] > row[best]) { second = best; best = j; }
      else if (second < 0 || row[j] > row[second]) { second = j; }
    }
    if (!total) return null;
    return { best: best - 1, margin: (row[best] - (second > 0 ? row[second] : 0)) / total };
  }
  function rowShade(row, colors) {
    var l = leaderOf(row);
    return l ? palette(colors[l.best])[binOf(l.margin)] : mix(NO_VOTES, 0.6);
  }

  function countyOf(key) { return key.split("|")[0]; }

  function frame(bounds) {
    if(!bounds.isValid()) return;
    var small=window.innerWidth<=640;
    map.fitBounds(bounds,{animate:false,paddingTopLeft:small?[12,94]:[document.getElementById("leftcol").offsetWidth + 32,30],
      paddingBottomRight:small?[12,Math.min(258,innerHeight*.34)]:[50,30],maxZoom:14});
  }
  // Keep the primary map's yellow independent of the precinct opacity slider.
  map.createPane("precinctHighlight").style.cssText = "z-index:456;pointer-events:none";
  const precinctHighlight = L.polygon([], {
    pane:"precinctHighlight", renderer:L.svg({pane:"precinctHighlight"}),
    color:"#ffff00", weight:3, opacity:1, fill:false, interactive:false
  });
  let countyLayer, hovered, countyMode = false, selectedCounty = null;
  document.getElementById("clearCounty").onclick = () => {
    selectedCounty = null;
    renderCountySelection();
    if (!hovered) hideInfo();
  };
  function renderCountySelection() {
    const panel = document.getElementById("countySelection");
    panel.hidden = !selectedCounty;
    if (selectedCounty) {
      showCountyInfo(selectedCounty, true);
      document.getElementById("info").scrollTop = 0;
    } else document.getElementById("countyResults").replaceChildren();
  }
  function clearHover() {
    if (hovered && countyMode) countyLayer.resetStyle(hovered);
    precinctHighlight.remove();
    hovered = pinned = null;
    hideInfo();
  }
  function syncHover() {
    const wide = !selectedTown && map.getZoom() < 10;
    if (!countyLayer || wide === countyMode) return;
    clearHover();
    countyMode = wide;
    if (wide) countyLayer.addTo(map);
    else countyLayer.remove();
  }
  function bindResults(l, display, county) {
    function highlight(pin, event) {
      if (countyMode !== county) return;
      clearHover();
      if (county && !activeCounties[l.feature.properties.n]) return;
      hovered = l;
      if (pin) pinned = l;
      display(pin,event.latlng);
      if (county) {
        l.setStyle({weight:3,color:COUNTY_HIGHLIGHT,opacity:1});
        l.bringToFront();
      } else {
        precinctHighlight.options.smoothFactor = l.options.smoothFactor;
        precinctHighlight.setLatLngs(l.getLatLngs()).addTo(map);
      }
    }
    l.on("mouseover", e => { if (!pinned) highlight(false,e); });
    if(!county)l.on("mousemove",e=>{
      if (!pinned && hovered===l && !selectedTown?.ward) updateLocalPanel(l.feature,e.latlng);
    });
    l.on("mouseout", () => { if (!pinned && hovered === l) clearHover(); });
    l.on("click", e => {
      L.DomEvent.stopPropagation(e);
      if (county) {
        clearHover();
        selectedCounty = l.feature.properties.n;
        renderCountySelection();
        if (innerWidth <= 640) document.getElementById("controls").classList.add("collapsed");
        frame(l.getBounds());
        return;
      }
      if (pinned === l) clearHover();
      else highlight(true,e);
    });
  }
  map.on("zoomend", syncHover);
  function render(zoom) {
    clearHover();
    syncHover();
    if (layer) map.removeLayer(layer);
    var feats = [];
    keysOf(mapContest()).forEach(function (key) {
      if (!selectedTown && !activeCounties[countyOf(key)]) return;
      var f=byId[key];
      if(f)feats.push(f);
    });
    layer = L.geoJSON({ type: "FeatureCollection", features: feats }, {
      renderer: renderer, smoothFactor: contest.district || contest.all ? 0 : 0.5,
      style: function (f) {
        var cell = cellOf(mapContest(), f.properties.id), shade = rowShade(cell.r, colorsFor(cell.c));
        return {fillColor:shade,fillOpacity:1,color:shade,weight:edgeWeight(),opacity:1};
      },
      onEachFeature: function (f, l) {
        bindResults(l, (pin,point) => showInfo(f,pin,point), false);
      }
    }).addTo(map);
    if (zoom && feats.length) {
      frame(layer.getBounds());
    }
    renderResults(DATA.contestById[contest.id],document.getElementById('results'),false);
    townSummary();
    renderCountySelection();
    {
      const county = singleCounty();
      const heading=document.querySelector("#results h2");
      if (county) heading.prepend(county.label + " County · ");
      const enabled=Object.keys(activeCounties).filter(id=>activeCounties[id]);
      if(enabled.length)heading.insertAdjacentHTML("afterend",turnoutLine(
        aggregateTurnout(local.counties,Object.fromEntries(enabled.map(id=>[id,1]))),
        county?"County ":enabled.length===102?"Illinois ":"Selected counties · "));

    }
    document.getElementById("results").scrollTop = 0;
  }
  map.on("click", function () { if (pinned) clearHover(); });
  // Edges get slightly heavier from zoom 12; restyle only when crossing that line
  var lastWeight = null;
  map.on("zoomend", function () {
    var w = edgeWeight();
    if (!layer || w === lastWeight) return;
    lastWeight = w;
    layer.eachLayer(function (l) { layer.resetStyle(l); });
  });

  // ── Panels ───────────────────────────────────────────────────────────────
  function title(c) {
    if (c.office === "statewide") return SHORT[c.name] || c.name;
    return OFFICE_LABEL[c.office] + (c.all ? ", all districts" : ", District " + c.district);
  }
  var PARTY_NAME = { DEM: "Democratic", REP: "Republican", IND: "Independent", LIB: "Libertarian", GRN: "Green",
                     ACP: "American Center", AMC: "American Center", WCP: "Working Class", WRI: "Write-ins" };

  function legendRamps(entries) {
    // entries: [[color, label]] -> shade ramps with the margin scale under them
    if (!entries.length) return "";
    var html = '<div class="note" style="margin-top:8px">Minimum winning margin (points)</div>';
    entries.forEach(function ([color, name]) {
      html += '<div class="legend-row"><div class="ramp">' + palette(color).map(function (shade, i) {
        const range = i + 1 === LIMITS.length ? "90+" : LIMITS[i] + " to under " + LIMITS[i + 1];
        return '<span title="' + range + ' points" style="background:' + shade + '"></span>';
      }).join("") + "</div><span>" + esc(name) + "</span></div>";
    });
    return html + '<div class="legend-scale">' + LIMITS.map(b => "<span>" + b + "</span>").join("") + "</div>";
  }

  function renderAllResults(contest,box,isLocal) {
    // Votes by party across every district, then each district's leader (click to open it)
    var byParty = {}, rows = [], leadColors = {}, sum = 0;
    contest.parts.forEach(function (c) {
      var tot = new Array(c.cands.length).fill(0), any = false;
      c.counties.forEach(function (cid) {
        if (!isLocal && !activeCounties[cid]) return;
        any = true;
        c.byCounty[cid].forEach(function (v, j) { tot[j] += v; });
      });
      if (!any) return;
      var colors = colorsFor(c), t = 0;
      tot.forEach(function (v, j) {
        var p = c.cands[j].party || "IND";
        byParty[p] = (byParty[p] || 0) + v; t += v;
      });
      sum += t;
      var l = leaderOf([0].concat(tot));
      if (l) rows.push({ c: c, name: c.cands[l.best].name, party: c.cands[l.best].party, color: colors[l.best],
                         share: tot[l.best] / t, opposed: c.cands.filter(function (x, j) { return x.party !== "WRI" && tot[j] > 0; }).length > 1 });
    });
    keysOf(contest).forEach(function (k) {
      if (!isLocal && !activeCounties[countyOf(k)]) return;
      var cell = cellOf(contest, k), l = leaderOf(cell.r);
      if (l) { var p = cell.c.cands[l.best].party; leadColors[colorsFor(cell.c)[l.best]] = PARTY_NAME[p] || p || "Other"; }
    });
    var html = "<h2>" + esc(title(contest)) + '</h2><div class="note" style="margin:-3px 0 6px">' + (isLocal?(selectedTown.ward?'Votes within the ward':'Votes within the municipality'):'Votes cast in the selected counties') + '</div>';
    Object.keys(byParty).sort(function (a, b) { return a === "WRI" ? 1 : b === "WRI" ? -1 : byParty[b] - byParty[a]; })
      .forEach(function (p) {
        if (!byParty[p]) return;
        html += '<div class="cand"><span class="sw" style="background:' + (PARTY_COLOR[p] || FALLBACK[0]) + '"></span>' +
          '<span class="nm">' + esc(PARTY_NAME[p] || p) + '</span><span class="v">' + fmt.format(byParty[p]) +
          '</span><span class="pc">' + pct(byParty[p] / sum) + "</span></div>";
      });
    var ramps = Object.keys(leadColors).map(function (col) { return [col, leadColors[col]]; })
      .sort(function (a, b) { return a[1] < b[1] ? -1 : 1; });
    if (!isLocal) html += legendRamps(ramps);
    html += '<div class="note" style="margin-top:8px">Leader in each district (click to open)</div>';
    rows.sort(function (a, b) { return a.c.district - b.c.district; }).forEach(function (r) {
      html += '<div class="cand dist" data-id="' + r.c.id + '" style="cursor:pointer"><span class="sw" style="background:' + r.color + '"></span>' +
        '<span class="nm" title="' + esc(r.name) + '">' + r.c.district + ". " + esc(r.name) + (r.party ? ' <span class="pt">' + esc(r.party) + "</span>" : "") +
        '</span><span class="v"></span><span class="pc">' + (r.opposed ? pct(r.share) : "unopp.") + "</span></div>";
    });
    box.innerHTML = rows.length ? html : "<h2>" + esc(title(contest)) + '</h2><div class="note">No selected county votes in these contests.</div>';
    box.querySelectorAll(".dist").forEach(function (d) { d.onclick = function () { selectContest(d.dataset.id, true); }; });
  }

  function renderResults(contest,box,isLocal) {
    if (contest.all) return renderAllResults(contest,box,isLocal);
    var n = contest.cands.length, tot = new Array(n).fill(0), counties = [];
    contest.counties.forEach(function (cid) {
      if (!isLocal && !activeCounties[cid]) return;
      counties.push(cid);
      contest.byCounty[cid].forEach(function (v, j) { tot[j] += v; });
    });
    var sum = tot.reduce(function (a, b) { return a + b; }, 0);
    var order = tot.map(function (v, j) { return j; }).sort(function (a, b) { return tot[b] - tot[a]; });
    var html = "<h2>" + esc(title(contest)) + "</h2>";
    var candRow = function (color, name, party, votes) {
      return '<div class="cand"><span class="sw" style="background:' + color + '"></span>' +
        '<span class="nm" title="' + esc(name) + '">' + esc(name) + (party ? ' <span class="pt">' + esc(party) + "</span>" : "") + "</span>" +
        '<span class="v">' + fmt.format(votes) + '</span><span class="pc">' + (sum ? pct(votes / sum) : "–") + "</span></div>";
    };
    var writeIns = 0;
    order.forEach(function (j) {
      var c = contest.cands[j];
      if (c.party === "WRI") { writeIns += tot[j]; return; }  // shown as one line below
      if (!tot[j]) return;
      html += candRow(candColor[j], c.name, c.party, tot[j]);
    });
    if (writeIns) html += candRow(PARTY_COLOR.WRI, "Write-ins", "", writeIns);
    if (isLocal) { box.innerHTML=html; return; }
    // Legend: shade ramps for candidates who lead somewhere on the map
    var leads = {};
    Object.keys(contest.rows).forEach(function (k) {
      if (!isLocal && !activeCounties[countyOf(k)]) return;
      var r = contest.rows[k], b = 1;
      for (var j = 2; j < r.length; j++) if (r[j] > r[b]) b = j;
      if (r[b] > 0) leads[b - 1] = true;
    });
    var leaders = order.filter(function (j) { return leads[j]; });
    if (leaders.length && contest.cands.filter(function (c) { return c.party !== "WRI"; }).length > 1) {
      html += legendRamps(leaders.map(j => [candColor[j], contest.cands[j].name.split(" & ")[0]]));
    }
    var extra=Object.entries(contest.unmapped).filter(function(pair){
      var id=pair[0].split(" · ")[0].split("|")[0].toLowerCase().replace(/[ .]/g,"");
      return activeCounties[id] && pair[1].some(Boolean);
    });
    if(extra.length)html+='<details><summary>Included in totals, unmapped ('+extra.length+')</summary>'+extra.map(function(pair){
      return "<p>"+esc(pair[0])+"<br>"+pair[1].map(function(v,j){return esc(contest.cands[j].name)+" "+fmt.format(v)}).join(" · ")+"</p>";
    }).join("")+"</details>";
    if (!counties.length) html = "<h2>" + esc(title(contest)) + '</h2><div class="note">No selected county votes in this contest.</div>';
    box.innerHTML = html;
  }

  var COUNTY_LABEL = {};
  function countyLabel(id) {
    if (!COUNTY_LABEL[id]) DATA.results.counties.forEach(function (c) { COUNTY_LABEL[c.id] = c.label; });
    return COUNTY_LABEL[id] || id;
  }

  function showCountyInfo(id, persistent) {
    if (!persistent && id === selectedCounty) return;
    // Read the complete race even when the selected town has a smaller result set.
    const race = DATA.contestById[contest.id];
    let cands = race.cands, colors = candColor, votes = race.byCounty?.[id] || [];
    if (race.all) {
      const totals = new Map();
      for (const part of race.parts) {
        part.byCounty[id]?.forEach((v,j) => {
          const party = part.cands[j].party || "IND";
          totals.set(party, (totals.get(party) || 0) + v);
        });
      }
      cands = Array.from(totals.keys(), party => ({name:PARTY_NAME[party] || party,party}));
      colors = cands.map(c => PARTY_COLOR[c.party] || FALLBACK[0]);
      votes = Array.from(totals.values());
    }
    const sum = votes.reduce((a,b) => a+b, 0);
    const order = votes.map((_,i) => i).sort((a,b) => votes[b]-votes[a]);
    const box = document.getElementById(persistent ? "countyResults" : "hoverResults");
    box.innerHTML =
      "<h3>" + esc(countyLabel(id)) + ' County</h3><div class="meta">' + esc(title(race)) +
      "<br>" + (sum ? fmt.format(sum) + " votes" : "No results for this race in this county") +
      "</div>" + (sum ? "<table>" + voteTable([sum,...votes], cands, colors, sum, order) : "");
    box.insertAdjacentHTML("beforeend",turnoutLine(local.counties[id],"County "));
    document.getElementById("info").style.display = "block";
  }
  function voteTable(row, cands, colors, sum, order) {
    let html = "";
    order.forEach(function (j) {
      if (!row[j + 1] && (cands[j].party === "WRI" || cands.length > 3)) return;
      var share = sum ? row[j + 1] / sum : 0;
      html += "<tr><td>" + esc(cands[j].name) + '<div class="bar" style="width:' + (share * 100) + "%;background:" + colors[j] +
        '"></div></td><td class="r">' + fmt.format(Math.round(row[j + 1])) + '</td><td class="r"><b>' + (sum ? pct(share) : "–") + "</b></td></tr>";
    });
    html += "</table>";
    return html;
  }
  function updateLocalPanel(f,point) {
    const panel=document.getElementById("hoverAreas");
    if(!panel || (selectedTown && selectedTown.n!=="Chicago"))return;
    const key=f.properties.id;
    const base=f.properties.p || key;
    const ward=base.match(/^cook\|CITYOFCHICAGOWARD(\d+)PRECINCT/);
    const names=placesByUnit.get(key)||placesByUnit.get(base)||[];
    const town=ward?"Chicago":names.find(n=>placeShapes?.[n] && insideTown(point,placeShapes[n]));
    const label=town||"";
    if(panel.dataset.place===label)return;
    panel.dataset.place=label;
    panel.replaceChildren();
    if(!town || (selectedTown && town!==selectedTown.n))return;
    const race=cellOf(mapContest(),key).c;
    for (const name of ward?[town,"Chicago Ward "+Number(ward[1])]:[town]) {
      if (name===selectedTown?.n) continue;
      const shares=local.areas[name];
      const {votes,estimated}=localVotes(race,shares);
      const sum=votes.reduce((a,b)=>a+b,0);
      const order=votes.map((_,i)=>i).sort((a,b)=>votes[b]-votes[a]);
      panel.insertAdjacentHTML("beforeend",'<section class="area-summary"><h3>'+esc(name)+'</h3>'+
        '<div class="meta">'+esc(title(race))+' · '+fmt.format(sum)+(estimated?' estimated':'')+' votes</div>'+
        '<table>'+voteTable([sum,...votes],race.cands,colorsFor(race),sum,order)+
        localTurnout(name)+'</section>');
    }
  }
  function showInfo(f, isPinned,point) {
    var p = f.properties, cell = cellOf(DATA.contestById[contest.id], p.id), c = cell.c, row = cell.r, colors = colorsFor(c);
    var base = p.p ? byId[p.p].properties : p;
    var sum = row.slice(1).reduce(function (a, b) { return a + b; }, 0);
    var order = row.slice(1).map(function (v, j) { return j; }).sort(function (a, b) { return row[b + 1] - row[a + 1]; });
    var wp = /^CHICAGO (\d+)-(\d+)$/.exec(base.n);
    var name = wp ? "Ward " + wp[1] + ", Precinct " + wp[2] : base.n;
    var html = (isPinned ? '<span class="pin">pinned · click to unpin</span>' : "") +
      "<h3>" + esc(name) + "</h3><div class=\"meta\">" + esc(countyLabel(base.c)) +
      (p.shared ? " · part in " + OFFICE_LABEL[c.office] + " " + p.d
           : contest.all ? " · " + OFFICE_LABEL[c.office] + " " + c.district : "") +
      "<br>" + fmt.format(Math.round(row[0])) + " votes</div><table>";
    html += voteTable(row, c.cands, colors, sum, order);
    html+=turnoutLine(local.units[base.id],"Precinct ");
    var src=DATA.results.sources[base.src];
    html+='<div class="meta" style="margin-top:6px">Boundary · '+(src?esc(src.city||src.county)+" · "+esc(src.updated):"2024 statewide file")+'</div>';
    var box = document.getElementById("info"); document.getElementById("hoverResults").innerHTML = '<div id="hoverAreas"></div>' + html;
    box.scrollTop = 0; box.style.display = "block";
    updateLocalPanel(f,point);
  }
  function hideInfo() {
    document.getElementById("hoverResults").replaceChildren();
    document.getElementById("info").style.display = selectedTown || selectedCounty ? "block" : "none";
  }
})();
