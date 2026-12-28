import extensionSvc from '../services/extensionSvc';
import utils from '../services/utils';

const config = {
  logLevel: 5,
  startOnLoad: false,
  securityLevel: 'strict',
  suppressErrorRendering: true,
  arrowMarkerAbsolute: false,
  theme: 'neutral',
  flowchart: {
    htmlLabels: true,
    curve: 'linear',
  },
  sequence: {
    diagramMarginX: 50,
    diagramMarginY: 10,
    actorMargin: 50,
    width: 150,
    height: 65,
    boxMargin: 10,
    boxTextMargin: 5,
    noteMargin: 10,
    messageMargin: 35,
    mirrorActors: true,
    bottomMarginAdj: 1,
    useMaxWidth: true,
  },
  gantt: {
    titleTopMargin: 25,
    barHeight: 20,
    barGap: 4,
    topPadding: 50,
    leftPadding: 75,
    gridLineStartPadding: 35,
    fontSize: 11,
    fontFamily: '"Open-Sans", "sans-serif"',
    numberSectionStyles: 4,
    axisFormat: '%Y-%m-%d',
  },
};

let mermaidPromise;
const loadMermaid = () => {
  if (!mermaidPromise) {
    // Loaded on first use as it is by far the largest dependency
    mermaidPromise = import('mermaid').then(({ default: mermaid }) => {
      mermaid.initialize(config);
      return mermaid;
    });
  }
  return mermaidPromise;
};

const render = async (elt) => {
  const source = elt.textContent;
  try {
    const mermaid = await loadMermaid();
    const { svg } = await mermaid.render(`mermaid-svg-${utils.uid()}`, source);
    elt.innerHTML = svg;
  } catch (e) {
    // Invalid diagram, most likely being typed. Keep showing the source.
  }
};

extensionSvc.onGetOptions((options, properties) => {
  options.mermaid = properties.extensions.mermaid.enabled;
});

extensionSvc.onSectionPreview((elt) => {
  const diagramElts = Array.from(elt.querySelectorAll('.prism.language-mermaid'));
  return Promise.all(diagramElts.map(diagramElt => render(diagramElt.parentNode)));
});
