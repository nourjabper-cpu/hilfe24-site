const GERMAN_TEXT_FIXES = [
  ['\u00C3\u00A4', '\u00E4'],
  ['\u00C3\u0084', '\u00C4'],
  ['\u00C3\u00B6', '\u00F6'],
  ['\u00C3\u0096', '\u00D6'],
  ['\u00C3\u00BC', '\u00FC'],
  ['\u00C3\u009C', '\u00DC'],
  ['\u00C3\u009F', '\u00DF'],
  ['\u00C3\u00A9', '\u00E9'],
  ['\u00C3\u00A8', '\u00E8'],
  ['\u00E2\u20AC\u201D', '\u2014'],
  ['\u00E2\u20AC\u201C', '\u2013'],
  ['\u00E2\u20AC\u017E', '\u201E'],
  ['\u00E2\u20AC\u015C', '\u201C'],
  ['\u00E2\u20AC\u009D', '\u201D'],
  ['\u00E2\u20AC\u2122', '\u2019'],
  ['\u00C2\u00B7', '\u00B7'],
  ['\u00C2\u00A9', '\u00A9'],
  ['\u00C2', ''],
];

function fixGermanText(value) {
  if (typeof value !== 'string') {
    return value;
  }

  return GERMAN_TEXT_FIXES.reduce((output, [broken, fixed]) => (
    output.split(broken).join(fixed)
  ), value).normalize('NFC');
}

function repairDocumentText(root = document.body) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const parentTag = node.parentElement?.tagName;
      if (!node.nodeValue || !node.nodeValue.trim() || parentTag === 'SCRIPT' || parentTag === 'STYLE') {
        return NodeFilter.FILTER_REJECT;
      }
      return NodeFilter.FILTER_ACCEPT;
    }
  });

  const textNodes = [];
  while (walker.nextNode()) {
    textNodes.push(walker.currentNode);
  }

  textNodes.forEach((node) => {
    const repaired = fixGermanText(node.nodeValue);
    if (repaired !== node.nodeValue) {
      node.nodeValue = repaired;
    }
  });

  document.querySelectorAll('[title],[placeholder],[aria-label]').forEach((el) => {
    ['title', 'placeholder', 'aria-label'].forEach((attr) => {
      const value = el.getAttribute(attr);
      if (!value) return;
      const repaired = fixGermanText(value);
      if (repaired !== value) {
        el.setAttribute(attr, repaired);
      }
    });
  });
}

document.addEventListener('DOMContentLoaded', () => {
  repairDocumentText();
});
