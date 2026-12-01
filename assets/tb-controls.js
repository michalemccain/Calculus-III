/* Interactive Textbook control library: public entry point.
     <script type="module" src="assets/tb-controls.js"></script>        (page-relative; never root-absolute)
   Figure modules (figures/interactive/chC/):
                     import { TB } from '../../../assets/tb-controls.js';  TB.defineFigure('fig-2-3-1', {...});
   Custom controls:  TB.registerControl('knob', {...}) from any module that imports TB relatively,
                     or drop assets/controls/knob.js in place: an unknown type is loaded from there on demand.
   Everything this module loads (controls/*.js, controls.css, ../figlib/theme.js) is resolved with
   new URL(..., import.meta.url), and data-tb-module with new URL(..., document.baseURI), so the site
   works under a project subpath such as https://user.github.io/repo/.
   Docs: docs/controls.md. Core: assets/controls/_core.js. Styles: assets/controls.css (injected automatically). */
import { TB } from './controls/_core.js';

export { TB };
export default TB;

const start = () => TB.boot(document);
if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
}
