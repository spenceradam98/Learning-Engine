// Writes Word (.docx) and PowerPoint (.pptx) files in the browser, with no
// library and no internet: both formats are zip files of XML, so this builds
// the XML and zips it with makeZip from engine.js. Pictures go in as PNG or
// JPEG bytes (media.js converts anything else when you add it).

import {makeZip} from "./engine.js";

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
// deck: {title, slides: [{layout: "title"|"content", title, bullets: [..], notes, credit, image: {type, data, w, h, caption} | null}]}
const SLIDE_W = 12192000, SLIDE_H = 6858000;  // 16:9
const P_NS = 'xmlns:a="' + NS_A + '" xmlns:r="' + NS_R + '" xmlns:p="' + NS_P + '"';
const GRP = '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>';
const CLR_MAP = '<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>';
const BOX = {title: [609600, 365125, 10972800, 1325563], body: [609600, 1825625, 10972800, 4351338],
  ctrTitle: [914400, 2130425, 10363200, 1470025], subTitle: [1828800, 3886200, 8534400, 1752600]};
const xfrm = (b) => '<a:xfrm><a:off x="' + b[0] + '" y="' + b[1] + '"/><a:ext cx="' + b[2] + '" cy="' + b[3] + '"/></a:xfrm>';
const rectGeom = '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>';

function placeholder(id, name, ph, box, paras, bodyPr) {
  return '<p:sp><p:nvSpPr><p:cNvPr id="' + id + '" name="' + name + '"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr>' + ph + "</p:nvPr></p:nvSpPr>" +
    "<p:spPr>" + (box ? xfrm(box) + rectGeom : "") + "</p:spPr>" +
    "<p:txBody>" + (bodyPr || "<a:bodyPr/>") + "<a:lstStyle/>" + (paras || '<a:p><a:endParaRPr lang="en-GB"/></a:p>') + "</p:txBody></p:sp>";
}
function aParas(lines, opts) {
  lines = (lines || []).filter((l) => String(l).trim());
  if (!lines.length) return '<a:p><a:endParaRPr lang="en-GB" dirty="0"/></a:p>';
  return lines.map((l) => "<a:p>" + (opts && opts.noBullet ? '<a:pPr marL="0" indent="0"' + (opts.center ? ' algn="ctr"' : "") + '><a:buNone/></a:pPr>' : opts && opts.center ? '<a:pPr algn="ctr"/>' : "") +
    boldRuns(l).map((r) => '<a:r><a:rPr lang="en-GB"' + (r.bold ? ' b="1"' : "") + ' dirty="0"/><a:t>' + xmlText(r.text) + "</a:t></a:r>").join("") + "</a:p>").join("");
}

function themeXml(name) {
  const solid = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>';
  const accents = ["2563EB", "0F766E", "B45309", "7C3AED", "BE123C", "15803D"];
  return XML_HEAD + '<a:theme xmlns:a="' + NS_A + '" name="' + name + '"><a:themeElements>' +
    '<a:clrScheme name="Learning Engine"><a:dk1><a:srgbClr val="1C2330"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1>' +
    '<a:dk2><a:srgbClr val="1E3A8A"/></a:dk2><a:lt2><a:srgbClr val="EEF2F8"/></a:lt2>' +
    accents.map((c, i) => "<a:accent" + (i + 1) + '><a:srgbClr val="' + c + '"/></a:accent' + (i + 1) + ">").join("") +
    '<a:hlink><a:srgbClr val="2563EB"/></a:hlink><a:folHlink><a:srgbClr val="7C3AED"/></a:folHlink></a:clrScheme>' +
    '<a:fontScheme name="Learning Engine"><a:majorFont><a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont>' +
    '<a:minorFont><a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/></a:minorFont></a:fontScheme>' +
    '<a:fmtScheme name="Learning Engine"><a:fillStyleLst>' + solid + solid + solid + "</a:fillStyleLst><a:lnStyleLst>" +
    [6350, 12700, 19050].map((w) => '<a:ln w="' + w + '">' + solid + "</a:ln>").join("") + "</a:lnStyleLst>" +
    "<a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst>" +
    "<a:bgFillStyleLst>" + solid + solid + solid + "</a:bgFillStyleLst></a:fmtScheme></a:themeElements><a:objectDefaults/><a:extraClrSchemeLst/></a:theme>";
}
const SLIDE_MASTER = XML_HEAD + "<p:sldMaster " + P_NS + '><p:cSld><p:bg><p:bgRef idx="1001"><a:schemeClr val="bg1"/></p:bgRef></p:bg><p:spTree>' + GRP +
  placeholder(2, "Title Placeholder 1", '<p:ph type="title"/>', BOX.title, '<a:p><a:r><a:rPr lang="en-GB"/><a:t>Click to edit the title</a:t></a:r></a:p>', '<a:bodyPr anchor="b"><a:normAutofit/></a:bodyPr>') +
  placeholder(3, "Text Placeholder 2", '<p:ph type="body" idx="1"/>', BOX.body, '<a:p><a:r><a:rPr lang="en-GB"/><a:t>Click to edit the text</a:t></a:r></a:p>', "<a:bodyPr><a:normAutofit/></a:bodyPr>") +
  "</p:spTree></p:cSld>" + CLR_MAP +
  '<p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/><p:sldLayoutId id="2147483650" r:id="rId2"/></p:sldLayoutIdLst>' +
  '<p:txStyles><p:titleStyle><a:lvl1pPr algn="l"><a:spcBef><a:spcPct val="0"/></a:spcBef><a:buNone/><a:defRPr sz="4000" b="1"><a:solidFill><a:schemeClr val="tx2"/></a:solidFill><a:latin typeface="+mj-lt"/></a:defRPr></a:lvl1pPr></p:titleStyle>' +
  '<p:bodyStyle><a:lvl1pPr marL="342900" indent="-342900" algn="l"><a:spcBef><a:spcPts val="1200"/></a:spcBef><a:buClr><a:schemeClr val="accent1"/></a:buClr><a:buFont typeface="Arial"/><a:buChar char="&#8226;"/>' +
  '<a:defRPr sz="2600"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill><a:latin typeface="+mn-lt"/></a:defRPr></a:lvl1pPr></p:bodyStyle>' +
  '<p:otherStyle><a:lvl1pPr><a:defRPr sz="1800"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill><a:latin typeface="+mn-lt"/></a:defRPr></a:lvl1pPr></p:otherStyle></p:txStyles></p:sldMaster>';
const LAYOUT_TITLE = XML_HEAD + "<p:sldLayout " + P_NS + ' type="title" preserve="1"><p:cSld name="Title Slide"><p:spTree>' + GRP +
  placeholder(2, "Title 1", '<p:ph type="ctrTitle"/>', BOX.ctrTitle, null, '<a:bodyPr anchor="b"><a:normAutofit/></a:bodyPr>').replace("<a:lstStyle/>", '<a:lstStyle><a:lvl1pPr algn="ctr"><a:defRPr sz="4800"/></a:lvl1pPr></a:lstStyle>') +
  placeholder(3, "Subtitle 2", '<p:ph type="subTitle" idx="1"/>', BOX.subTitle, null, "<a:bodyPr><a:normAutofit/></a:bodyPr>")
    .replace("<a:lstStyle/>", '<a:lstStyle><a:lvl1pPr marL="0" indent="0" algn="ctr"><a:buNone/><a:defRPr sz="2400"><a:solidFill><a:schemeClr val="tx2"/></a:solidFill></a:defRPr></a:lvl1pPr></a:lstStyle>') +
  '</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>';
const LAYOUT_CONTENT = XML_HEAD + "<p:sldLayout " + P_NS + ' type="obj" preserve="1"><p:cSld name="Title and Content"><p:spTree>' + GRP +
  placeholder(2, "Title 1", '<p:ph type="title"/>', null) + placeholder(3, "Content Placeholder 2", '<p:ph idx="1"/>', null) +
  '</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>';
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

function slideXml(s, rImg) {
  let tree;
  if (s.layout === "title") {
    tree = placeholder(2, "Title 1", '<p:ph type="ctrTitle"/>', null, aParas([s.title || " "], {center: true})) +
      placeholder(3, "Subtitle 2", '<p:ph type="subTitle" idx="1"/>', null, aParas(s.bullets, {noBullet: true, center: true}));
  } else {
    const bullets = (s.bullets || []).filter((b) => String(b).trim());
    tree = placeholder(2, "Title 1", '<p:ph type="title"/>', null, aParas([s.title || " "]));
    let imgBox = BOX.body;
    if (bullets.length || !rImg) {
      const bodyBox = rImg ? [BOX.body[0], BOX.body[1], 5791200, BOX.body[3]] : null;
      tree += placeholder(3, "Content Placeholder 2", '<p:ph idx="1"/>', bodyBox, aParas(bullets), "<a:bodyPr><a:normAutofit/></a:bodyPr>");
      imgBox = [6553200, BOX.body[1], 5029200, BOX.body[3]];
    }
    if (rImg) {
      const fit = fitBox(s.image.w, s.image.h, imgBox[2], imgBox[3]);
      const box = [imgBox[0] + Math.round((imgBox[2] - fit.cx) / 2), imgBox[1] + Math.round((imgBox[3] - fit.cy) / 2), fit.cx, fit.cy];
      tree += '<p:pic><p:nvPicPr><p:cNvPr id="4" name="Picture 3" descr="' + xmlText(s.image.caption || "") + '"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr>' +
        '<p:blipFill><a:blip r:embed="' + rImg + '"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr>' + xfrm(box) + rectGeom + "</p:spPr></p:pic>";
    }
    if (rImg && s.credit) {
      tree += '<p:sp><p:nvSpPr><p:cNvPr id="5" name="Picture credit"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr>' + xfrm([609600, 6309360, 10972800, 320040]) + rectGeom +
        '<a:noFill/></p:spPr><p:txBody><a:bodyPr wrap="square" lIns="0" tIns="0" rIns="0" bIns="0"><a:normAutofit/></a:bodyPr><a:lstStyle/><a:p><a:r><a:rPr lang="en-GB" sz="900" dirty="0">' +
        '<a:solidFill><a:srgbClr val="7A8597"/></a:solidFill></a:rPr><a:t>' + xmlText(s.credit) + "</a:t></a:r></a:p></p:txBody></p:sp>";
    }
  }
  return XML_HEAD + "<p:sld " + P_NS + "><p:cSld><p:spTree>" + GRP + tree + "</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>";
}
function notesXml(notes) {
  const paras = String(notes || "").split(/\n+/).map((l) => l.trim()).filter(Boolean);
  return XML_HEAD + "<p:notes " + P_NS + "><p:cSld><p:spTree>" + GRP +
    '<p:sp><p:nvSpPr><p:cNvPr id="2" name="Slide Image Placeholder 1"/><p:cNvSpPr><a:spLocks noGrp="1" noRot="1" noChangeAspect="1"/></p:cNvSpPr><p:nvPr><p:ph type="sldImg"/></p:nvPr></p:nvSpPr><p:spPr>' + xfrm(NOTES_BOX.img) + rectGeom + "</p:spPr></p:sp>" +
    placeholder(3, "Notes Placeholder 2", '<p:ph type="body" idx="1"/>', NOTES_BOX.body, aParas(paras, {noBullet: true})) +
    "</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:notes>";
}

export function makePptx(deck) {
  const slides = (deck.slides || []).length ? deck.slides : [{layout: "title", title: deck.title || "Presentation", bullets: []}];
  const files = [], over = [], presRels = [["rId1", "slideMaster", "slideMasters/slideMaster1.xml"], ["rId2", "notesMaster", "notesMasters/notesMaster1.xml"],
    ["rId3", "theme", "theme/theme1.xml"], ["rId4", "presProps", "presProps.xml"], ["rId5", "viewProps", "viewProps.xml"], ["rId6", "tableStyles", "tableStyles.xml"]];
  const ct = (part, kind) => over.push([part, "application/vnd.openxmlformats-officedocument." + kind]);
  slides.forEach((s, i) => {
    const n = i + 1, slideRels = [["rId1", "slideLayout", "../slideLayouts/slideLayout" + (s.layout === "title" ? 1 : 2) + ".xml"],
      ["rId2", "notesSlide", "../notesSlides/notesSlide" + n + ".xml"]];
    let rImg = null;
    if (s.image && s.image.data) {
      const name = "image" + n + "." + ext(s.image.type);
      files.push({path: "ppt/media/" + name, data: s.image.data});
      slideRels.push(["rId3", "image", "../media/" + name]);
      rImg = "rId3";
    }
    files.push({path: "ppt/slides/slide" + n + ".xml", text: slideXml(s, rImg)});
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
  ct("/ppt/slideLayouts/slideLayout1.xml", "presentationml.slideLayout+xml");
  ct("/ppt/slideLayouts/slideLayout2.xml", "presentationml.slideLayout+xml");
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
    {path: "ppt/slideMasters/slideMaster1.xml", text: SLIDE_MASTER},
    {path: "ppt/slideMasters/_rels/slideMaster1.xml.rels", text: rels([["rId1", "slideLayout", "../slideLayouts/slideLayout1.xml"], ["rId2", "slideLayout", "../slideLayouts/slideLayout2.xml"], ["rId3", "theme", "../theme/theme1.xml"]])},
    {path: "ppt/slideLayouts/slideLayout1.xml", text: LAYOUT_TITLE},
    {path: "ppt/slideLayouts/_rels/slideLayout1.xml.rels", text: rels([["rId1", "slideMaster", "../slideMasters/slideMaster1.xml"]])},
    {path: "ppt/slideLayouts/slideLayout2.xml", text: LAYOUT_CONTENT},
    {path: "ppt/slideLayouts/_rels/slideLayout2.xml.rels", text: rels([["rId1", "slideMaster", "../slideMasters/slideMaster1.xml"]])},
    {path: "ppt/notesMasters/notesMaster1.xml", text: NOTES_MASTER},
    {path: "ppt/notesMasters/_rels/notesMaster1.xml.rels", text: rels([["rId1", "theme", "../theme/theme2.xml"]])},
    {path: "ppt/theme/theme1.xml", text: themeXml("Learning Engine")},
    {path: "ppt/theme/theme2.xml", text: themeXml("Learning Engine Notes")},
  ].concat(files));
}
