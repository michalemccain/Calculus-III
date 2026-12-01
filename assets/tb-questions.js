/* Quick Check entry point. Load with a relative URL:
 *   <script type="module" src="assets/tb-questions.js"></script>   (or ../assets/... from a subfolder)
 * It hydrates every <section class="checkpoint" data-checkpoint="{...}"> emitted by the LaTeX pipeline
 * (and any element with data-tb-question="{...}") and removes the "coming soon" note.
 * Question types live in ./questions/<type>.js and are imported lazily, relative to import.meta.url. */
import { TB, boot } from './questions/_core.js';

export { TB };
export default TB;

const start = () => { boot(document).then(() => { document.documentElement.dataset.tbQuestions = 'ready'; }); };
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
else start();
