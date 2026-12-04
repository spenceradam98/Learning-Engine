// Writes Word (.docx) and PowerPoint (.pptx) files in the browser, with no
// library and no internet: both formats are zip files of XML, so this builds
// the XML and zips it with makeZip from engine.js. Pictures go in as PNG or
// JPEG bytes (media.js converts anything else when you add it).

import {makeZip} from "./engine.js";
import * as D from "./slide-design.js";

const NS_A = "http://schemas.openxmlformats.org/drawingml/2006/main";
const NS_R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const NS_P = "http://schemas.openxmlformats.org/presentationml/2006/main";
const NS_W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const NS_REL = "http://schemas.openxmlformats.org/package/2006/relationships";
const NS_CT = "http://schemas.openxmlformats.org/package/2006/content-types";
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/";
const XML_HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const EMU_PER_PX = 9525;

// Text safe to put inside XML: escaped, and without the control characters XML forbids.
export function xmlText(s) {
  return String(s == null ? "" : s).replace(/[^\x09\x0A\x0D\x20-퟿-�\u{10000}-\u{10FFFF}]/gu, "")
    .replace(/[&<>"]/g, (c) => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;"}[c]));
}
const ext = (type) => (type === "jpeg" || type === "jpg" || type === "image/jpeg" ? "jpeg" : "png");

// Fits a picture of w x h (pixels) inside a box, keeping its shape. Returns EMUs.
export function fitBox(w, h, boxW, boxH) {
  w = w > 0 ? w : 4; h = h > 0 ? h : 3;
  const s = Math.min(boxW / w, boxH / h);
  return {cx: Math.round(w * s), cy: Math.round(h * s)};
}

function rels(list) {
  return XML_HEAD + '<Relationships xmlns="' + NS_REL + '">' +
    list.map((r) => '<Relationship Id="' + r[0] + '" Type="' + (r[1].startsWith("http") ? r[1] : REL + r[1]) + '" Target="' + r[2] + '"/>').join("") + "</Relationships>";
}
function coreProps(title) {
  const now = new Date().toISOString().replace(/\.\d+Z$/, "Z");
  return XML_HEAD + '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" ' +
    'xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">' +
    "<dc:title>" + xmlText(title) + "</dc:title>" +
    '<dcterms:created xsi:type="dcterms:W3CDTF">' + now + '</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">' + now + "</dcterms:modified>" +
    "</cp:coreProperties>";
}
// The full set of document properties PowerPoint itself writes, so stricter
// readers (PowerPoint for Mac, Keynote) find everything they look for.
function appProps(extra) {
  return XML_HEAD + '<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes">' +
    "<TotalTime>0</TotalTime><Application>Learning Engine</Application>" + (extra || "") +
    "<ScaleCrop>false</ScaleCrop><LinksUpToDate>false</LinksUpToDate><SharedDoc>false</SharedDoc><HyperlinksChanged>false</HyperlinksChanged><AppVersion>16.0000</AppVersion></Properties>";
}
const APP_PROPS = appProps();
const PKG_RELS = (main) => rels([["rId1", "officeDocument", main], ["rId2", "http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties", "docProps/core.xml"],
  ["rId3", "extended-properties", "docProps/app.xml"]]);
function contentTypes(overrides) {
  return XML_HEAD + '<Types xmlns="' + NS_CT + '">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    '<Default Extension="png" ContentType="image/png"/><Default Extension="jpeg" ContentType="image/jpeg"/>' +
    '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>' +
    '<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>' +
    overrides.map((o) => '<Override PartName="' + o[0] + '" ContentType="' + o[1] + '"/>').join("") + "</Types>";
}

// Splits "some **bold** text" into runs.
function boldRuns(text) {
  const out = [];
  String(text).split(/(\*\*[^*]+\*\*)/).forEach((part) => {
    if (!part) return;
    const m = part.match(/^\*\*([^*]+)\*\*$/);
    out.push({text: m ? m[1] : part, bold: !!m});
  });
  return out;
}

// ------------------------------------------------------------------- Word ---
// blocks: [{kind: "title"|"subtitle"|"h1"|"h2"|"p"|"li", text}, {kind: "fig", n, caption, image: {type, data, w, h}}]
const PAGE_W_TWIPS = 11906, PAGE_H_TWIPS = 16838, MARGIN_TWIPS = 1440;  // A4, 2.54 cm margins
const TEXT_W_EMU = (PAGE_W_TWIPS - 2 * MARGIN_TWIPS) * 635, MAX_IMG_H_EMU = 8.5 * 914400;

const DOCX_STYLES = XML_HEAD + '<w:styles xmlns:w="' + NS_W + '">' +
  '<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="Calibri" w:cs="Calibri"/><w:sz w:val="24"/><w:szCs w:val="24"/><w:lang w:val="en-GB"/></w:rPr></w:rPrDefault>' +
  '<w:pPrDefault><w:pPr><w:spacing w:after="160" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>' +
  '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>' +
  '<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:spacing w:after="80"/></w:pPr><w:rPr><w:sz w:val="48"/><w:szCs w:val="48"/></w:rPr></w:style>' +
  '<w:style w:type="paragraph" w:styleId="Subtitle"><w:name w:val="Subtitle"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:spacing w:after="320"/></w:pPr><w:rPr><w:color w:val="595959"/></w:rPr></w:style>' +
  '<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="360" w:after="120"/><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:sz w:val="32"/><w:szCs w:val="32"/></w:rPr></w:style>' +
  '<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="240" w:after="80"/><w:outlineLvl w:val="1"/></w:pPr><w:rPr><w:b/><w:sz w:val="28"/><w:szCs w:val="28"/></w:rPr></w:style>' +
  '<w:style w:type="paragraph" w:styleId="Caption"><w:name w:val="caption"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:jc w:val="center"/><w:spacing w:after="240"/></w:pPr><w:rPr><w:i/><w:sz w:val="20"/><w:szCs w:val="20"/></w:rPr></w:style>' +
  "</w:styles>";

function wRuns(text) {
  return boldRuns(text).map((r) => "<w:r>" + (r.bold ? "<w:rPr><w:b/></w:rPr>" : "") + '<w:t xml:space="preserve">' + xmlText(r.text) + "</w:t></w:r>").join("");
}
function wPara(style, text, extra) {
  return "<w:p>" + (style || extra ? "<w:pPr>" + (style ? '<w:pStyle w:val="' + style + '"/>' : "") + (extra || "") + "</w:pPr>" : "") + wRuns(text) + "</w:p>";
}
function wPicture(id, rid, name, descr, cx, cy) {
  return '<w:p><w:pPr><w:keepNext/><w:jc w:val="center"/><w:spacing w:after="60"/></w:pPr><w:r><w:drawing>' +
    '<wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="' + cx + '" cy="' + cy + '"/>' +
    '<wp:docPr id="' + id + '" name="Picture ' + id + '" descr="' + xmlText(descr) + '"/>' +
    '<wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr>' +
    '<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic>' +
    '<pic:nvPicPr><pic:cNvPr id="' + id + '" name="' + name + '"/><pic:cNvPicPr/></pic:nvPicPr>' +
    '<pic:blipFill><a:blip r:embed="' + rid + '"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>' +
    '<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="' + cx + '" cy="' + cy + '"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>' +
    "</pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>";
}

export function makeDocx(doc) {
  const files = [], body = [], imgRels = [];
  let pic = 0;
  for (const b of doc.blocks || []) {
    if (b.kind === "fig") {
      if (!b.image || !b.image.data) continue;
      pic++;
      const e = ext(b.image.type), name = "image" + pic + "." + e, rid = "rIdImg" + pic;
      // pixels at 96 dpi, shrunk to fit the page
      const natW = (b.image.w || 800) * EMU_PER_PX, natH = (b.image.h || 600) * EMU_PER_PX;
      const box = fitBox(natW, natH, Math.min(TEXT_W_EMU, natW), Math.min(MAX_IMG_H_EMU, natH));
      files.push({path: "word/media/" + name, data: b.image.data});
      imgRels.push([rid, "image", "media/" + name]);
      body.push(wPicture(pic, rid, name, b.caption || "Figure " + b.n, box.cx, box.cy));
      body.push(wPara("Caption", "Figure " + b.n + (b.caption ? ": " + b.caption : "")));
    } else if (b.kind === "title") body.push(wPara("Title", b.text));
    else if (b.kind === "subtitle") body.push(wPara("Subtitle", b.text));
    else if (b.kind === "h1") body.push(wPara("Heading1", b.text));
    else if (b.kind === "h2") body.push(wPara("Heading2", b.text));
    else if (b.kind === "li") body.push(wPara(null, "•\t" + b.text, '<w:tabs><w:tab w:val="left" w:pos="360"/></w:tabs><w:spacing w:after="60"/><w:ind w:left="360" w:hanging="360"/>'));
    else body.push(wPara(null, b.text));
  }
  if (!body.length) body.push("<w:p/>");
  const document = XML_HEAD + '<w:document xmlns:w="' + NS_W + '" xmlns:r="' + NS_R + '" ' +
    'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="' + NS_A + '" ' +
    'xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><w:body>' + body.join("") +
    '<w:sectPr><w:pgSz w:w="' + PAGE_W_TWIPS + '" w:h="' + PAGE_H_TWIPS + '"/><w:pgMar w:top="' + MARGIN_TWIPS + '" w:right="' + MARGIN_TWIPS +
    '" w:bottom="' + MARGIN_TWIPS + '" w:left="' + MARGIN_TWIPS + '" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>';
  return makeZip([
    {path: "[Content_Types].xml", text: contentTypes([
      ["/word/document.xml", "application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"],
      ["/word/styles.xml", "application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"]])},
    {path: "_rels/.rels", text: PKG_RELS("word/document.xml")},
    {path: "docProps/core.xml", text: coreProps(doc.title || "")},
    {path: "docProps/app.xml", text: APP_PROPS},
    {path: "word/document.xml", text: document},
    {path: "word/styles.xml", text: DOCX_STYLES},
    {path: "word/_rels/document.xml.rels", text: rels([["rIdStyles", "styles", "styles.xml"]].concat(imgRels))},
  ].concat(files));
}

// ------------------------------------------------------------- PowerPoint ---
// deck: {title, theme: a theme id or object (slide-design.js), slides: [slide (see media.js blankSlide),
//   with image: {type, data, w, h, caption} | null and credit: "..."]}
// Each slide is drawn from the same plan as the app's preview (slide-design.js),
// as real PowerPoint shapes: titles and points are placeholders, so they show in
// PowerPoint's outline and can be edited, and diagrams are shapes and arrows.
const SLIDE_W = 12192000, SLIDE_H = 6858000;  // 16:9
const PT = 12700;  // EMU per point
const P_NS = 'xmlns:a="' + NS_A + '" xmlns:r="' + NS_R + '" xmlns:p="' + NS_P + '"';
const GRP = '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>';
const CLR_MAP = '<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>';
const e = (v) => Math.round(v * PT);
const xfrm = (b, rot) => "<a:xfrm" + (rot ? ' rot="' + (((Math.round(rot) % 360) + 360) % 360) * 60000 + '"' : "") + '><a:off x="' + b[0] + '" y="' + b[1] + '"/><a:ext cx="' + b[2] + '" cy="' + b[3] + '"/></a:xfrm>';
const rectGeom = '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>';
const ptBox = (it) => [e(it.x), e(it.y), Math.max(1, e(it.w)), Math.max(1, e(it.h))];
const fill = (hex, alpha) => '<a:solidFill><a:srgbClr val="' + hex + '"' + (alpha != null && alpha < 1 ? '><a:alpha val="' + Math.round(alpha * 100000) + '"/></a:srgbClr>' : "/>") + "</a:solidFill>";
const solidBg = (hex) => '<p:bg><p:bgPr><a:solidFill><a:srgbClr val="' + hex + '"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>';
const asTheme = (t) => (t && typeof t === "object" ? t : D.getTheme(t));
const DUMMY_FIELD = "{B6F15528-21DE-4FAA-801E-634DDDAF4B2B}";

// Placeholder tags. Which ones each slide layout has decides which a slide may use.
const PH = {title: '<p:ph type="title"/>', ctrTitle: '<p:ph type="ctrTitle"/>', subTitle: '<p:ph type="subTitle" idx="1"/>',
  body1: '<p:ph idx="1"/>', body2: '<p:ph idx="2"/>', secBody: '<p:ph type="body" idx="1"/>',
  ftr: '<p:ph type="ftr" sz="quarter" idx="11"/>', sldNum: '<p:ph type="sldNum" sz="quarter" idx="12"/>'};
const LAYOUT_FILES = [  // [type, name, placeholders it has]
  ["title", "Title Slide", ["ctrTitle", "subTitle"]],
  ["obj", "Title and Content", ["title", "body1", "ftr", "sldNum"]],
  ["secHead", "Section Header", ["title", "secBody", "ftr", "sldNum"]],
  ["twoObj", "Two Content", ["title", "body1", "body2", "ftr", "sldNum"]],
  ["titleOnly", "Title Only", ["title", "ftr", "sldNum"]],
];
const LAYOUT_OF = {title: 1, closing: 1, content: 2, section: 3, two_column: 4, picture: 5, stats: 5, diagram: 5, quote: 5};
function phTag(it, layoutNo) {
  if (!it.ph) return "";
  const have = LAYOUT_FILES[layoutNo - 1][2];
  let key = it.ph;
  if (key === "body") key = layoutNo === 3 ? "secBody" : layoutNo === 4 ? "body" + (it.idx || 1) : "body1";
  return have.includes(key) ? PH[key] : "";
}

function runs(p) {
  const rPr = (bold) => '<a:rPr lang="en-GB" sz="' + Math.round(p.size * 100) + '"' + (bold || p.bold ? ' b="1"' : ' b="0"') + (p.italic ? ' i="1"' : "") + ' dirty="0">' +
    fill(p.color, p.alpha) + '<a:latin typeface="' + xmlText(p.font || "Calibri") + '"/><a:cs typeface="' + xmlText(p.font || "Calibri") + '"/></a:rPr>';
  const out = [];
  String(p.text).split("\n").forEach((line, i) => {
    if (i) out.push(rPr(false).replace("<a:rPr", "<a:br><a:rPr").replace("</a:rPr>", "</a:rPr></a:br>"));
    boldRuns(line).forEach((r) => out.push("<a:r>" + rPr(r.bold) + "<a:t>" + xmlText(r.text) + "</a:t></a:r>"));
  });
  return out.join("");
}
function paraXml(p, box) {
  const algn = {l: "l", ctr: "ctr", r: "r"}[p.align || box.align] || "l";
  let pPr = '<a:pPr algn="' + algn + '"' + (p.bullet ? ' marL="' + e(p.indent || 0) + '" indent="' + -e(22) + '"' : ' marL="0" indent="0"') + ">" +
    '<a:lnSpc><a:spcPct val="100000"/></a:lnSpc><a:spcBef><a:spcPts val="' + Math.round((p.gap || 0) * p.size * 100) + '"/></a:spcBef>';
  pPr += p.bullet ? '<a:buClr><a:srgbClr val="' + p.bulletColor + '"/></a:buClr><a:buSzPct val="62000"/><a:buFont typeface="Arial"/><a:buChar char="' + xmlText(p.bullet) + '"/>' : "<a:buNone/>";
  pPr += "</a:pPr>";
  if (box.ph === "sldNum") return "<a:p>" + pPr + '<a:fld id="' + DUMMY_FIELD + '" type="slidenum">' + runs(p).replace(/^<a:r>|<\/a:r>$/g, "") + "</a:fld></a:p>";
  return "<a:p>" + pPr + runs(p) + "</a:p>";
}
function shapeXml(it, id, layoutNo, rImg, img) {
  const anchor = {t: "t", ctr: "ctr", b: "b"}[it.anchor] || "t";
  if (it.kind === "text") {
    const ph = phTag(it, layoutNo);
    const nv = '<p:nvSpPr><p:cNvPr id="' + id + '" name="' + xmlText(it.name || (ph ? "Placeholder " : "Text ") + id) + '"/>' +
      (ph ? '<p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr>' + ph + "</p:nvPr>" : '<p:cNvSpPr txBox="1"/><p:nvPr/>') + "</p:nvSpPr>";
    return "<p:sp>" + nv + "<p:spPr>" + xfrm(ptBox(it)) + rectGeom + "<a:noFill/></p:spPr>" +
      '<p:txBody><a:bodyPr wrap="square" lIns="0" tIns="0" rIns="0" bIns="0" anchor="' + anchor + '" rtlCol="0">' + (ph && /title|body/i.test(ph) ? "<a:normAutofit/>" : "<a:noAutofit/>") + "</a:bodyPr><a:lstStyle/>" +
      it.paras.map((p) => paraXml(p, it)).join("") + "</p:txBody></p:sp>";
  }
  if (it.kind === "image") {
    if (!rImg || !img) return "";
    const f = fitBox(img.w, img.h, e(it.w), e(it.h));
    const b = [e(it.x) + Math.round((e(it.w) - f.cx) / 2), e(it.y) + Math.round((e(it.h) - f.cy) / 2), f.cx, f.cy];
    return '<p:pic><p:nvPicPr><p:cNvPr id="' + id + '" name="Picture ' + id + '" descr="' + xmlText(img.caption || "") + '"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr>' +
      '<p:blipFill><a:blip r:embed="' + rImg + '"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr>' + xfrm(b) + rectGeom + "</p:spPr></p:pic>";
  }
  const prst = it.kind === "arrow" ? "rightArrow" : it.ellipse ? "ellipse" : it.round ? "roundRect" : "rect";
  const geom = '<a:prstGeom prst="' + prst + '"><a:avLst>' + (prst === "roundRect" ? '<a:gd name="adj" fmla="val 8000"/>' : "") + "</a:avLst></a:prstGeom>";
  const fl = it.alpha === 0 ? "<a:noFill/>" : fill(it.fill, it.alpha);
  const ln = it.line ? '<a:ln w="' + e(2) + '">' + fill(it.line) + "</a:ln>" : "<a:ln><a:noFill/></a:ln>";
  return '<p:sp><p:nvSpPr><p:cNvPr id="' + id + '" name="' + (it.kind === "arrow" ? "Arrow " : "Shape ") + id + '"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>' +
    xfrm(ptBox(it), it.rot) + geom + fl + ln + "</p:spPr></p:sp>";
}
function slideXml(s, rImg, ctx) {
  const layoutNo = LAYOUT_OF[s.layout] || 2;
  const img = rImg ? s.image : null;
  const plan = D.planSlide(s, ctx.theme, {n: ctx.n, deckTitle: ctx.deckTitle, section: ctx.section, image: img, credit: img ? s.credit : ""});
  const tree = plan.items.map((it, k) => shapeXml(it, k + 2, layoutNo, rImg, img)).join("");
  return XML_HEAD + "<p:sld " + P_NS + "><p:cSld>" + solidBg(plan.bg) + "<p:spTree>" + GRP + tree + "</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>";
}

// The theme, master and layouts carry the deck's colours and fonts, so a slide
// added in PowerPoint matches the rest.
function themeXml(name, th) {
  const solid = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>';
  const accents = [th.accent, th.accent2, th.head, th.muted, "BE123C", "15803D"];
  const dark = D.isDarkTheme(th);
  return XML_HEAD + '<a:theme xmlns:a="' + NS_A + '" name="' + xmlText(name) + '"><a:themeElements>' +
    '<a:clrScheme name="' + xmlText(th.name) + '"><a:dk1><a:srgbClr val="' + (dark ? th.bg : th.text) + '"/></a:dk1><a:lt1><a:srgbClr val="' + (dark ? th.text : th.bg) + '"/></a:lt1>' +
    '<a:dk2><a:srgbClr val="' + th.dark + '"/></a:dk2><a:lt2><a:srgbClr val="' + th.soft + '"/></a:lt2>' +
    accents.map((c, i) => "<a:accent" + (i + 1) + '><a:srgbClr val="' + c + '"/></a:accent' + (i + 1) + ">").join("") +
    '<a:hlink><a:srgbClr val="' + th.accent + '"/></a:hlink><a:folHlink><a:srgbClr val="' + th.accent2 + '"/></a:folHlink></a:clrScheme>' +
    '<a:fontScheme name="' + xmlText(th.name) + '"><a:majorFont><a:latin typeface="' + xmlText(th.headFont) + '"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont>' +
    '<a:minorFont><a:latin typeface="' + xmlText(th.bodyFont) + '"/><a:ea typeface=""/><a:cs typeface=""/></a:minorFont></a:fontScheme>' +
    '<a:fmtScheme name="Learning Engine"><a:fillStyleLst>' + solid + solid + solid + "</a:fillStyleLst><a:lnStyleLst>" +
    [6350, 12700, 19050].map((w) => '<a:ln w="' + w + '">' + solid + "</a:ln>").join("") + "</a:lnStyleLst>" +
    "<a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst>" +
    "<a:bgFillStyleLst>" + solid + solid + solid + "</a:bgFillStyleLst></a:fmtScheme></a:themeElements><a:objectDefaults/><a:extraClrSchemeLst/></a:theme>";
}
function placeholder(id, name, ph, box, paras, bodyPr, lst) {
  return '<p:sp><p:nvSpPr><p:cNvPr id="' + id + '" name="' + name + '"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr>' + ph + "</p:nvPr></p:nvSpPr>" +
    "<p:spPr>" + (box ? xfrm(box) + rectGeom : "") + "</p:spPr>" +
    "<p:txBody>" + (bodyPr || "<a:bodyPr/>") + (lst || "<a:lstStyle/>") + (paras || '<a:p><a:endParaRPr lang="en-GB"/></a:p>') + "</p:txBody></p:sp>";
}
const pBox = (x, y, w, h) => [e(x), e(y), e(w), e(h)];
const BOXES = {title: pBox(56, 30, 848, 92), body1: pBox(56, 160, 848, 320), body2: pBox(492, 160, 412, 320), ctrTitle: pBox(96, 92, 700, 168), subTitle: pBox(96, 276, 640, 120),
  secBody: pBox(80, 328, 640, 120), ftr: pBox(56, 506, 560, 18), sldNum: pBox(844, 506, 80, 18)};
function lvl(size, color, font, extra) {
  return '<a:lstStyle><a:lvl1pPr ' + (extra || "") + '><a:defRPr sz="' + size * 100 + '">' + fill(color) + '<a:latin typeface="' + xmlText(font) + '"/></a:defRPr></a:lvl1pPr></a:lstStyle>';
}
function masterXml(th) {
  const body = '<a:lvl1pPr marL="' + e(26) + '" indent="' + -e(22) + '" algn="l"><a:spcBef><a:spcPts val="1200"/></a:spcBef><a:buClr><a:srgbClr val="' + th.accent + '"/></a:buClr><a:buSzPct val="62000"/><a:buFont typeface="Arial"/><a:buChar char="&#9632;"/>' +
    '<a:defRPr sz="2400">' + fill(th.text) + '<a:latin typeface="+mn-lt"/></a:defRPr></a:lvl1pPr>' +
    '<a:lvl2pPr marL="' + e(52) + '" indent="' + -e(22) + '" algn="l"><a:spcBef><a:spcPts val="400"/></a:spcBef><a:buClr><a:srgbClr val="' + th.muted + '"/></a:buClr><a:buFont typeface="Arial"/><a:buChar char="&#8211;"/>' +
    '<a:defRPr sz="2000">' + fill(th.muted) + '<a:latin typeface="+mn-lt"/></a:defRPr></a:lvl2pPr>';
  return XML_HEAD + "<p:sldMaster " + P_NS + "><p:cSld>" + solidBg(th.bg) + "<p:spTree>" + GRP +
    placeholder(2, "Title Placeholder 1", PH.title, BOXES.title, '<a:p><a:r><a:rPr lang="en-GB"/><a:t>Click to edit the title</a:t></a:r></a:p>', '<a:bodyPr anchor="b" lIns="0" tIns="0" rIns="0" bIns="0"><a:normAutofit/></a:bodyPr>') +
    placeholder(3, "Text Placeholder 2", '<p:ph type="body" idx="1"/>', BOXES.body1, '<a:p><a:r><a:rPr lang="en-GB"/><a:t>Click to edit the text</a:t></a:r></a:p>', '<a:bodyPr lIns="0" tIns="0" rIns="0" bIns="0"><a:normAutofit/></a:bodyPr>') +
    placeholder(4, "Footer Placeholder 3", PH.ftr, BOXES.ftr, null, '<a:bodyPr anchor="ctr" lIns="0" tIns="0" rIns="0" bIns="0"/>', lvl(10, th.muted, th.bodyFont)) +
    placeholder(5, "Slide Number Placeholder 4", PH.sldNum, BOXES.sldNum, '<a:p><a:pPr algn="r"/><a:fld id="' + DUMMY_FIELD + '" type="slidenum"><a:rPr lang="en-GB"/><a:t>&#8249;#&#8250;</a:t></a:fld></a:p>',
      '<a:bodyPr anchor="ctr" lIns="0" tIns="0" rIns="0" bIns="0"/>', lvl(11, th.muted, th.bodyFont, 'algn="r"')) +
    "</p:spTree></p:cSld>" + CLR_MAP +
    '<p:sldLayoutIdLst>' + LAYOUT_FILES.map((l, i) => '<p:sldLayoutId id="' + (2147483649 + i) + '" r:id="rId' + (i + 1) + '"/>').join("") + "</p:sldLayoutIdLst>" +
    '<p:txStyles><p:titleStyle><a:lvl1pPr algn="l"><a:spcBef><a:spcPct val="0"/></a:spcBef><a:buNone/><a:defRPr sz="3600" b="1">' + fill(th.head) + '<a:latin typeface="+mj-lt"/></a:defRPr></a:lvl1pPr></p:titleStyle>' +
    "<p:bodyStyle>" + body + "</p:bodyStyle>" +
    '<p:otherStyle><a:lvl1pPr><a:defRPr sz="1800">' + fill(th.text) + '<a:latin typeface="+mn-lt"/></a:defRPr></a:lvl1pPr></p:otherStyle></p:txStyles></p:sldMaster>';
}
function layoutXml(i, th) {
  const [type, name, phs] = LAYOUT_FILES[i];
  const darkBg = type === "title" || type === "secHead";
  const shapes = phs.map((k, j) => {
    let lst = "", body = '<a:bodyPr lIns="0" tIns="0" rIns="0" bIns="0"><a:normAutofit/></a:bodyPr>';
    if (k === "ctrTitle") { lst = lvl(50, th.onDark, th.headFont, 'algn="l"'); body = '<a:bodyPr anchor="b" lIns="0" tIns="0" rIns="0" bIns="0"><a:normAutofit/></a:bodyPr>'; }
    else if (k === "subTitle" || k === "secBody") lst = lvl(22, th.darkSub, th.bodyFont, 'marL="0" indent="0"').replace("<a:defRPr", "<a:buNone/><a:defRPr");
    else if (k === "title" && darkBg) lst = lvl(46, th.onDark, th.headFont);
    const box = type === "twoObj" && k === "body1" ? pBox(56, 160, 412, 320) : type === "secHead" && k === "title" ? pBox(80, 120, 640, 170) : BOXES[k];
    return placeholder(j + 2, name + " " + (j + 1), PH[k], box, null, body, lst || undefined);
  }).join("");
  return XML_HEAD + "<p:sldLayout " + P_NS + ' type="' + type + '" preserve="1"><p:cSld name="' + name + '">' + (darkBg ? solidBg(th.dark) : "") + "<p:spTree>" + GRP + shapes +
    '</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>';
}
const NOTES_BOX = {img: [685800, 1143000, 5486400, 3086100], body: [685800, 4400550, 5486400, 3600450]};
const NOTES_MASTER = XML_HEAD + "<p:notesMaster " + P_NS + '><p:cSld><p:bg><p:bgRef idx="1001"><a:schemeClr val="bg1"/></p:bgRef></p:bg><p:spTree>' + GRP +
  '<p:sp><p:nvSpPr><p:cNvPr id="2" name="Slide Image Placeholder 1"/><p:cNvSpPr><a:spLocks noGrp="1" noRot="1" noChangeAspect="1"/></p:cNvSpPr><p:nvPr><p:ph type="sldImg" idx="2"/></p:nvPr></p:nvSpPr>' +
  "<p:spPr>" + xfrm(NOTES_BOX.img) + rectGeom + '<a:noFill/><a:ln w="12700"><a:solidFill><a:prstClr val="black"/></a:solidFill></a:ln></p:spPr></p:sp>' +
  placeholder(3, "Notes Placeholder 2", '<p:ph type="body" sz="quarter" idx="3"/>', NOTES_BOX.body, '<a:p><a:r><a:rPr lang="en-GB"/><a:t>Click to edit the notes</a:t></a:r></a:p>') +
  "</p:spTree></p:cSld>" + CLR_MAP +
  '<p:notesStyle><a:lvl1pPr marL="0" algn="l"><a:defRPr sz="1200"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill><a:latin typeface="+mn-lt"/></a:defRPr></a:lvl1pPr></p:notesStyle></p:notesMaster>';

// PowerPoint and Keynote fall back on these for any text that sets nothing itself.
const DEFAULT_TEXT_STYLE = "<p:defaultTextStyle>" + [0, 1, 2, 3, 4].map((i) => "<a:lvl" + (i + 1) + 'pPr marL="' + i * 457200 +
  '" algn="l" defTabSz="914400" rtl="0" eaLnBrk="1" latinLnBrk="0" hangingPunct="1"><a:defRPr sz="1800" kern="1200"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill>' +
  '<a:latin typeface="+mn-lt"/><a:ea typeface="+mn-ea"/><a:cs typeface="+mn-cs"/></a:defRPr></a:lvl' + (i + 1) + "pPr>").join("") + "</p:defaultTextStyle>";

function aParas(lines) {
  if (!lines.length) return '<a:p><a:endParaRPr lang="en-GB" dirty="0"/></a:p>';
  return lines.map((l) => '<a:p><a:pPr marL="0" indent="0"><a:buNone/></a:pPr>' + boldRuns(l).map((r) => '<a:r><a:rPr lang="en-GB"' + (r.bold ? ' b="1"' : "") + ' dirty="0"/><a:t>' + xmlText(r.text) + "</a:t></a:r>").join("") + "</a:p>").join("");
}
// Fills in what a slide from an older version (or a test) leaves out.
function normSlide(s) {
  const layout = D.layoutId(s.layout), arr = (v) => (Array.isArray(v) ? v.map(String) : []);
  const out = Object.assign({}, s, {layout, title: String(s.title || ""), subtitle: s.subtitle == null ? "" : String(s.subtitle), bullets: arr(s.bullets), bullets2: arr(s.bullets2),
    stats: Array.isArray(s.stats) ? s.stats : [], diagram: s.diagram && Array.isArray(s.diagram.items) ? s.diagram : {type: "flow", items: []}});
  if ((layout === "title" || layout === "section" || layout === "closing") && s.subtitle == null && out.bullets.length) { out.subtitle = out.bullets.join("\n"); out.bullets = []; }
  if (!D.takesImage(layout)) out.image = null;
  return out;
}
function notesXml(notes) {
  const paras = String(notes || "").split(/\n+/).map((l) => l.trim()).filter(Boolean);
  return XML_HEAD + "<p:notes " + P_NS + "><p:cSld><p:spTree>" + GRP +
    '<p:sp><p:nvSpPr><p:cNvPr id="2" name="Slide Image Placeholder 1"/><p:cNvSpPr><a:spLocks noGrp="1" noRot="1" noChangeAspect="1"/></p:cNvSpPr><p:nvPr><p:ph type="sldImg"/></p:nvPr></p:nvSpPr><p:spPr>' + xfrm(NOTES_BOX.img) + rectGeom + "</p:spPr></p:sp>" +
    placeholder(3, "Notes Placeholder 2", '<p:ph type="body" idx="1"/>', NOTES_BOX.body, aParas(paras)) +
    "</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:notes>";
}

export function makePptx(deck) {
  const slides = ((deck.slides || []).length ? deck.slides : [{layout: "title", title: deck.title || "Presentation"}]).map(normSlide);
  const th = asTheme(deck.theme);
  let section = 0;
  const files = [], over = [], presRels = [["rId1", "slideMaster", "slideMasters/slideMaster1.xml"], ["rId2", "notesMaster", "notesMasters/notesMaster1.xml"],
    ["rId3", "theme", "theme/theme1.xml"], ["rId4", "presProps", "presProps.xml"], ["rId5", "viewProps", "viewProps.xml"], ["rId6", "tableStyles", "tableStyles.xml"]];
  const ct = (part, kind) => over.push([part, "application/vnd.openxmlformats-officedocument." + kind]);
  slides.forEach((s, i) => {
    const n = i + 1, slideRels = [["rId1", "slideLayout", "../slideLayouts/slideLayout" + (LAYOUT_OF[s.layout] || 2) + ".xml"],
      ["rId2", "notesSlide", "../notesSlides/notesSlide" + n + ".xml"]];
    let rImg = null;
    if (s.image && s.image.data) {
      const name = "image" + n + "." + ext(s.image.type);
      files.push({path: "ppt/media/" + name, data: s.image.data});
      slideRels.push(["rId3", "image", "../media/" + name]);
      rImg = "rId3";
    }
    if (s.layout === "section") section++;
    files.push({path: "ppt/slides/slide" + n + ".xml", text: slideXml(s, rImg, {theme: th, n, section, deckTitle: i ? deck.title || "" : ""})});
    files.push({path: "ppt/slides/_rels/slide" + n + ".xml.rels", text: rels(slideRels)});
    files.push({path: "ppt/notesSlides/notesSlide" + n + ".xml", text: notesXml(s.notes)});
    files.push({path: "ppt/notesSlides/_rels/notesSlide" + n + ".xml.rels", text: rels([["rId1", "notesMaster", "../notesMasters/notesMaster1.xml"], ["rId2", "slide", "../slides/slide" + n + ".xml"]])});
    presRels.push(["rId" + (10 + i), "slide", "slides/slide" + n + ".xml"]);
    ct("/ppt/slides/slide" + n + ".xml", "presentationml.slide+xml");
    ct("/ppt/notesSlides/notesSlide" + n + ".xml", "presentationml.notesSlide+xml");
  });
  const presentation = XML_HEAD + "<p:presentation " + P_NS + ' saveSubsetFonts="1">' +
    '<p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:notesMasterIdLst><p:notesMasterId r:id="rId2"/></p:notesMasterIdLst>' +
    "<p:sldIdLst>" + slides.map((s, i) => '<p:sldId id="' + (256 + i) + '" r:id="rId' + (10 + i) + '"/>').join("") + "</p:sldIdLst>" +
    '<p:sldSz cx="' + SLIDE_W + '" cy="' + SLIDE_H + '"/><p:notesSz cx="6858000" cy="9144000"/>' + DEFAULT_TEXT_STYLE + "</p:presentation>";
  ct("/ppt/presentation.xml", "presentationml.presentation.main+xml");
  ct("/ppt/slideMasters/slideMaster1.xml", "presentationml.slideMaster+xml");
  LAYOUT_FILES.forEach((l, i) => ct("/ppt/slideLayouts/slideLayout" + (i + 1) + ".xml", "presentationml.slideLayout+xml"));
  ct("/ppt/notesMasters/notesMaster1.xml", "presentationml.notesMaster+xml");
  ct("/ppt/theme/theme1.xml", "theme+xml");
  ct("/ppt/theme/theme2.xml", "theme+xml");
  ct("/ppt/presProps.xml", "presentationml.presProps+xml");
  ct("/ppt/viewProps.xml", "presentationml.viewProps+xml");
  ct("/ppt/tableStyles.xml", "presentationml.tableStyles+xml");
  return makeZip([
    {path: "[Content_Types].xml", text: contentTypes(over)},
    {path: "_rels/.rels", text: PKG_RELS("ppt/presentation.xml")},
    {path: "docProps/core.xml", text: coreProps(deck.title || "")},
    {path: "docProps/app.xml", text: appProps("<PresentationFormat>On-screen Show (16:9)</PresentationFormat><Slides>" + slides.length + "</Slides><Notes>" + slides.length + "</Notes><HiddenSlides>0</HiddenSlides><MMClips>0</MMClips>")},
    {path: "ppt/presentation.xml", text: presentation},
    {path: "ppt/_rels/presentation.xml.rels", text: rels(presRels)},
    {path: "ppt/presProps.xml", text: XML_HEAD + "<p:presentationPr " + P_NS + "/>"},
    {path: "ppt/viewProps.xml", text: XML_HEAD + "<p:viewPr " + P_NS + '><p:gridSpacing cx="76200" cy="76200"/></p:viewPr>'},
    {path: "ppt/tableStyles.xml", text: XML_HEAD + '<a:tblStyleLst xmlns:a="' + NS_A + '" def="{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}"/>'},
    {path: "ppt/slideMasters/slideMaster1.xml", text: masterXml(th)},
    {path: "ppt/slideMasters/_rels/slideMaster1.xml.rels", text: rels(LAYOUT_FILES.map((l, i) => ["rId" + (i + 1), "slideLayout", "../slideLayouts/slideLayout" + (i + 1) + ".xml"])
      .concat([["rId" + (LAYOUT_FILES.length + 1), "theme", "../theme/theme1.xml"]]))},
    {path: "ppt/notesMasters/notesMaster1.xml", text: NOTES_MASTER},
    {path: "ppt/notesMasters/_rels/notesMaster1.xml.rels", text: rels([["rId1", "theme", "../theme/theme2.xml"]])},
    {path: "ppt/theme/theme1.xml", text: themeXml("Learning Engine " + th.name, th)},
    {path: "ppt/theme/theme2.xml", text: themeXml("Learning Engine Notes", D.THEMES.classic)},
  ].concat(LAYOUT_FILES.flatMap((l, i) => [{path: "ppt/slideLayouts/slideLayout" + (i + 1) + ".xml", text: layoutXml(i, th)},
    {path: "ppt/slideLayouts/_rels/slideLayout" + (i + 1) + ".xml.rels", text: rels([["rId1", "slideMaster", "../slideMasters/slideMaster1.xml"]])}]), files));
}
