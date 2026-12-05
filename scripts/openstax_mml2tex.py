# -*- coding: utf-8 -*-
"""Presentation-MathML → LaTeX for OpenStax Calculus Volume 3."""
from bs4 import NavigableString
import re

MO = {
    '≃': r'\simeq ', '≅': r'\cong ', '∼': r'\sim ', '−': '-', '–': '-', '—': '-', '≤': r'\le ', '≥': r'\ge ', '≠': r'\ne ',
    '≈': r'\approx ', '∈': r'\in ', '∉': r'\notin ', '±': r'\pm ', '∓': r'\mp ',
    '×': r'\times ', '·': r'\cdot ', '⋅': r'\cdot ', '∞': r'\infty ',
    '→': r'\to ', '←': r'\leftarrow ', '↔': r'\leftrightarrow ',
    '⇒': r'\Rightarrow ', '⇐': r'\Leftarrow ', '⇔': r'\Leftrightarrow ',
    '′': "'", '″': "''", '‴': "'''",
    '…': r'\ldots ', '⋯': r'\cdots ', '⋮': r'\vdots ', '⋱': r'\ddots ',
    '°': r'^{\circ}', 'º': r'^{\circ}', '∫': r'\int ', '∬': r'\iint ', '∭': r'\iiint ', '∮': r'\oint ', '∑': r'\sum ',
    '∏': r'\prod ', '∂': r'\partial ', '∇': r'\nabla ',
    '∅': r'\emptyset ', '∪': r'\cup ', '∩': r'\cap ', '⊂': r'\subset ',
    '⊆': r'\subseteq ', '⊃': r'\supset ', '⊇': r'\supseteq ',
    '|': r'|', '{': r'\{', '}': r'\}', '<': '<', '>': '>',
    '∣': r'\mid ', '∥': r'\parallel ', '‖': r'\| ', '÷': r'\div ', '∘': r'\circ ',
    '∧': r'\wedge ', '∨': r'\vee ', '¬': r'\neg ', '∀': r'\forall ',
    '∃': r'\exists ', 'ℝ': r'\mathbb{R}', 'ℕ': r'\mathbb{N}',
    'ℤ': r'\mathbb{Z}', 'ℚ': r'\mathbb{Q}', 'ℂ': r'\mathbb{C}',
    'ℓ': r'\ell ', 'ℏ': r'\hbar ', '∠': r'\angle ',
    '⊗': r'\otimes ', '⊕': r'\oplus ', '⊙': r'\odot ',
    '⟨': r'\langle ', '⟩': r'\rangle ', '〈': r'\langle ', '〉': r'\rangle ',
    '⌊': r'\lfloor ', '⌋': r'\rfloor ', '⌈': r'\lceil ', '⌉': r'\rceil ',
    '⁡': '', '⁢': '', '⁣': '', '\u2062': '', '\u2061': '', '\u2063': '',
    '\u200b': '', '\xa0': r'\ ', ' ': ' ',
}
GREEK = {
    'α': 'alpha', 'β': 'beta', 'γ': 'gamma', 'δ': 'delta', 'ε': 'varepsilon',
    'ϵ': 'epsilon', 'ζ': 'zeta', 'η': 'eta', 'θ': 'theta', 'ϑ': 'vartheta',
    'ι': 'iota', 'κ': 'kappa', 'λ': 'lambda', 'μ': 'mu', 'ν': 'nu', 'ξ': 'xi',
    'π': 'pi', 'ϖ': 'varpi', 'ρ': 'rho', 'ϱ': 'varrho', 'σ': 'sigma',
    'ς': 'varsigma', 'τ': 'tau', 'υ': 'upsilon', 'φ': 'varphi', 'ϕ': 'phi',
    'χ': 'chi', 'ψ': 'psi', 'ω': 'omega',
    'Γ': 'Gamma', 'Δ': 'Delta', 'Θ': 'Theta', 'Λ': 'Lambda', 'Ξ': 'Xi',
    'Π': 'Pi', 'Σ': 'Sigma', 'Φ': 'Phi', 'Ψ': 'Psi', 'Ω': 'Omega', 'Υ': 'Upsilon',
    # Capital Greek letters that look exactly like Latin capitals (no TeX macro exists).
    'Α': 'mathrm{A}', 'Β': 'mathrm{B}', 'Ε': 'mathrm{E}', 'Ζ': 'mathrm{Z}', 'Η': 'mathrm{H}',
    'Ι': 'mathrm{I}', 'Κ': 'mathrm{K}', 'Μ': 'mathrm{M}', 'Ν': 'mathrm{N}', 'Ο': 'mathrm{O}',
    'Ρ': 'mathrm{P}', 'Τ': 'mathrm{T}', 'Χ': 'mathrm{X}',
}
FUNCS = {
    'sin', 'cos', 'tan', 'cot', 'sec', 'csc',
    'sinh', 'cosh', 'tanh', 'coth', 'sech', 'csch',
    'arcsin', 'arccos', 'arctan', 'arccot', 'arcsec', 'arccsc',
    'ln', 'log', 'exp', 'lim', 'max', 'min', 'det', 'sup', 'inf',
    'Pr', 'gcd', 'deg', 'dim', 'ker', 'arg', 'hom',
}
OPEN = {'(': ')', '[': ']', '{': '}', '⌊': '⌋', '⌈': '⌉', '⟨': '⟩', '〈': '〉', '|': '|'}
CLOSE_TEX = {')': ')', ']': ']', '}': r'\}', '⌋': r'\rfloor ', '⌉': r'\rceil ', '⟩': r'\rangle ', '〉': r'\rangle ', '|': '|'}
OPEN_TEX = {'(': '(', '[': '[', '{': r'\{', '⌊': r'\lfloor ', '⌈': r'\lceil ', '⟨': r'\langle ', '〈': r'\langle ', '|': '|'}
LIMIT_OPS = {'∫', '∬', '∭', '∮', '∑', '∏', 'lim', 'max', 'min', 'sup', 'inf', 'Pr'}

UNMAPPED = set()
UNHANDLED = []


def reset():
    UNMAPPED.clear()
    UNHANDLED.clear()


def mo_tex(s):
    s = s.strip() if s.strip() else s
    out = ''
    for ch in s:
        if ch in MO:
            out += MO[ch]
        elif ord(ch) < 128:
            out += ch
        elif ch in GREEK:
            out += '\\' + GREEK[ch] + ' '
        else:
            UNMAPPED.add(ch)
            out += ch
    return out


def mi_tex(s, variant=None):
    s = s.strip()
    if len(s) > 1 and s in FUNCS:
        return '\\' + s + ' '
    out = ''
    for ch in s:
        if ch in GREEK:
            out += '\\' + GREEK[ch] + ' '
        elif ord(ch) < 128:
            out += ch
        elif ch in MO:
            out += MO[ch]
        else:
            UNMAPPED.add(ch)
            out += ch
    if variant:
        return wrap_variant(out, variant)
    if len(s) == 1 or out.startswith('\\'):
        return out
    return '\\mathrm{' + out + '}'


def wrap_variant(s, variant):
    s = s.strip()
    if not variant or variant in ('italic', 'normal'):
        return s
    if variant in ('bold', 'bold-italic'):
        return '\\mathbf{' + s + '}'
    if variant in ('double-struck',):
        return '\\mathbb{' + s + '}'
    if variant in ('script', 'bold-script'):
        return '\\mathcal{' + s + '}'
    if variant in ('fraktur', 'bold-fraktur'):
        return '\\mathfrak{' + s + '}'
    if variant in ('sans-serif', 'bold-sans-serif', 'sans-serif-italic', 'sans-serif-bold-italic'):
        return '\\mathsf{' + s + '}'
    if variant == 'monospace':
        return '\\mathtt{' + s + '}'
    return s


def has_tall(el):
    if el.name in ('mfrac', 'mtable', 'msqrt', 'mroot', 'munderover', 'munder', 'mover'):
        return True
    return any(d.name in ('mfrac', 'mtable', 'msqrt', 'mroot', 'munderover') for d in el.find_all(True))


class Ctx:
    def __init__(self, display=False):
        self.display = display



def vert_wrap(inner):
    """Wrap tall content in vertical bars.

    Bare `|\\begin{array}...\\end{array}|` is mis-parsed by MathJax 2 (Canvas Lite):
    the bars don't stretch, entries scatter, and a duplicate copy of the matrix
    often appears. Use amsmath `vmatrix` when the body is a single array, otherwise left/right bars.
    """
    inner = inner.strip()
    m = re.fullmatch(r'\\begin\{array\}\{[^}]*\}\s*(.*)\\end\{array\}', inner, re.S)
    if m:
        return '\\begin{vmatrix} ' + m.group(1).strip() + ' \\end{vmatrix}'
    return '\\left| ' + inner + ' \\right| '


def row_kids(n):
    """Children of an mrow, peeling off single-child wrapper mrows."""
    while n.name == 'mrow':
        kids = [c for c in n.children if getattr(c, 'name', None)]
        if len(kids) == 1 and kids[0].name == 'mrow':
            n = kids[0]
            continue
        return kids
    return [n]


def conv_children(nodes, ctx, script):
    nodes = [n for n in nodes if getattr(n, 'name', None)]
    out = []
    i = 0
    while i < len(nodes):
        n = nodes[i]
        if n.name == 'mo' and n.get_text().strip() in OPEN and n.get('stretchy') != 'false':
            o = n.get_text().strip()
            c = OPEN[o]
            depth = 0
            j = None
            for k in range(i + 1, len(nodes)):
                m = nodes[k]
                if m.name == 'mo':
                    t = m.get_text().strip()
                    if o == '|':
                        # Open and close are the same glyph; pair with the next '|'.
                        if t == '|':
                            j = k
                            break
                    elif t == c:
                        if depth == 0:
                            j = k
                            break
                        depth -= 1
                    elif t == o:
                        depth += 1
            if j is not None and any(has_tall(x) for x in nodes[i + 1:j]):
                inner = conv_children(nodes[i + 1:j], ctx, script)
                if o == '|':
                    out.append(vert_wrap(inner))
                else:
                    out.append('\\left' + OPEN_TEX[o] + ' ' + inner + ' \\right' + CLOSE_TEX[c] + ' ')
                i = j + 1
                continue
        # Some OpenStax determinants group as: <mo>|</mo><mrow><mtable/> <mo>|</mo></mrow>
        # The close bar is not a sibling of the open bar, so the scan above misses it.
        if (n.name == 'mo' and n.get_text().strip() == '|' and n.get('stretchy') != 'false'
                and i + 1 < len(nodes) and nodes[i + 1].name == 'mrow'):
            kids = row_kids(nodes[i + 1])
            if (kids and kids[-1].name == 'mo' and kids[-1].get_text().strip() == '|'
                    and any(has_tall(x) for x in kids[:-1])):
                inner = conv_children(kids[:-1], ctx, script)
                out.append(vert_wrap(inner))
                i = i + 2
                continue
        out.append(conv(n, ctx, script))
        i += 1
    return ''.join(out)


def grp(x):
    return '{' + x.strip() + '}'


def variant_of(n):
    return n.get('mathvariant')


def conv(n, ctx, script=False):
    if isinstance(n, NavigableString):
        return ''
    t = n.name
    kids = [c for c in n.children if getattr(c, 'name', None)]
    if t == 'math':
        sem = n.find('semantics')
        root = sem if sem else n
        pres = [c for c in root.children
                if getattr(c, 'name', None) and c.name not in ('annotation-xml', 'annotation')]
        return conv_children(pres, ctx, script)
    if t in ('mrow', 'mpadded', 'mphantom'):
        return conv_children(kids, ctx, script)
    if t == 'mstyle':
        inner_ctx = ctx
        if n.get('displaystyle') == 'true' and not script:
            inner_ctx = Ctx(True)
        if n.get('scriptlevel', '').startswith('+'):
            inner = conv_children(kids, inner_ctx, True)
        else:
            inner = conv_children(kids, inner_ctx, script)
        return wrap_variant(inner, n.get('mathvariant')) if n.get('mathvariant') else inner
    if t == 'mn':
        return n.get_text().strip().replace('−', '-').replace('\u2212', '-').replace('–', '-')
    if t == 'mi':
        return mi_tex(n.get_text(), variant_of(n))
    if t == 'mo':
        return mo_tex(n.get_text())
    if t == 'mtext':
        s = n.get_text().replace('\xa0', ' ')
        lead = ' ' if s[:1] == ' ' else ''
        trail = ' ' if s[-1:] == ' ' else ''
        core = s.strip()
        if core in FUNCS:
            return '\\' + core + ' '
        if core in ('−', '-', '–'):
            return '-'
        if core in ('′', '″', '‴'):
            return MO[core]
        if core in ('/', ',', '.', ':', ';', '=', '+', '!', '?'):
            return core
        if not core:
            return '\\ '
        if n.get('mathvariant') in ('bold', 'bold-italic'):
            return wrap_variant(core, 'bold')
        # MathJax \text{} is literal (no textmacros): '\%' shows a backslash and raw '%' starts a TeX comment.
        # Emit TeX-special characters in math mode between \text{} pieces. '_' is safe raw inside \text{}.
        core = core.replace('\\', '\\backslash ')
        pieces = re.split(r'([%&#$])', lead + core + trail)
        out = ''
        for k, pc in enumerate(pieces):
            if k % 2:
                out += '\\' + pc
            elif pc:
                out += '\\text{' + pc + '}'
        return out
    if t == 'mspace':
        w = n.get('width', '')
        m = re.match(r'([\d.]+)em', w or '')
        if m:
            v = float(m.group(1))
            if v >= 1.5:
                return '\\qquad '
            if v >= 0.9:
                return '\\quad '
            if v >= 0.5:
                return '\\ '
            if v >= 0.25:
                return '\\; '
            return '\\, '
        return '\\, '
    if t == 'mfrac':
        a, b = kids[0], kids[1]
        if (n.get('linethickness') or '') in ('0', '0pt', '0em'):
            return '\\binom' + grp(conv(a, ctx, script)) + grp(conv(b, ctx, script))
        cmd = '\\dfrac' if (ctx.display and not script) else '\\frac'
        return cmd + grp(conv(a, ctx, script)) + grp(conv(b, ctx, script))
    if t == 'msqrt':
        return '\\sqrt' + grp(conv_children(kids, ctx, script))
    if t == 'mroot':
        return '\\sqrt[' + conv(kids[1], ctx, True) + ']' + grp(conv(kids[0], ctx, script))
    if t == 'msup':
        sup = kids[1].get_text().strip()
        if sup and all(ch in "′'″‴" for ch in sup):   # prime superscript: TeX shorthand f' not f^{'}
            primes = sup.replace("″", "''").replace("‴", "'''").replace("′", "'")
            return base(kids[0], ctx, script) + primes
        return base(kids[0], ctx, script) + '^' + grp(conv(kids[1], ctx, True))
    if t == 'msub':
        return base(kids[0], ctx, script) + '_' + grp(conv(kids[1], ctx, True))
    if t == 'msubsup':
        return (base(kids[0], ctx, script)
                + '_' + grp(conv(kids[1], ctx, True))
                + '^' + grp(conv(kids[2], ctx, True)))
    if t == 'mover':
        b = conv(kids[0], ctx, script)
        o = kids[1].get_text().strip()
        acc = {
            '¯': '\\overline', '―': '\\overline', '‾': '\\overline',
            '–': '\\overline', '—': '\\overline', '-': '\\overline', '−': '\\overline',
            '→': '\\overrightarrow', '←': '\\overleftarrow',
            '^': '\\hat', 'ˆ': '\\hat',
            '˙': '\\dot', '¨': '\\ddot',
            '~': '\\tilde', '˜': '\\tilde',
            '˘': '\\breve', 'ˇ': '\\check',
            '_': '\\overline',
        }.get(o)
        if acc:
            return acc + grp(b)
        return '\\overset' + grp(conv(kids[1], ctx, True)) + grp(b)
    if t == 'munder':
        base_tex = conv(kids[0], ctx, script)
        under = conv(kids[1], ctx, True)
        if is_limit_op(kids[0]):
            return base_tex + '_' + grp(under)
        return '\\underset' + grp(under) + grp(base_tex)
    if t == 'munderover':
        return (conv(kids[0], ctx, script)
                + '_' + grp(conv(kids[1], ctx, True))
                + '^' + grp(conv(kids[2], ctx, True)))
    if t == 'mfenced':
        o = n.get('open', '(')
        c = n.get('close', ')')
        sep = n.get('separators', ',')
        parts = [conv(k, ctx, script) for k in kids]
        seps = list(sep) if sep else [',']
        inner = parts[0] if parts else ''
        for i, p in enumerate(parts[1:], 0):
            s = seps[i] if i < len(seps) else seps[-1]
            inner += mo_tex(s) + p
        tall = any(has_tall(k) for k in kids)
        ot = OPEN_TEX.get(o, o)
        ct = CLOSE_TEX.get(c, c)
        if tall:
            return '\\left' + ot + ' ' + inner + ' \\right' + ct + ' '
        return ot + inner + ct
    if t == 'mtable':
        rows = [r for r in kids if r.name in ('mtr', 'mlabeledtr') and r.find('mtd')]
        if not rows:
            return ''
        def cells_of(r):
            return [c for c in r.children if getattr(c, 'name', None) == 'mtd']
        ncol = max(len(cells_of(r)) for r in rows)
        first = cells_of(rows[0])
        table_align = (n.get('columnalign') or '').split()
        spec = ''
        for i, c in enumerate(first):
            a = c.get('columnalign') or (table_align[i] if i < len(table_align) else 'center')
            spec += {'right': 'r', 'left': 'l', 'center': 'c'}.get(a, 'c')
        spec = spec + 'c' * (ncol - len(spec))
        lines = []
        for r in rows:
            cells = [conv_children([x for x in c.children], ctx, script).strip()
                     for c in cells_of(r)]
            lines.append(' & '.join(cells))
        return '\\begin{array}{' + spec + '} ' + ' \\\\ '.join(lines) + ' \\end{array}'
    if t == 'menclose':
        return '\\boxed' + grp(conv_children(kids, ctx, script))
    if t == 'mmultiscripts':
        # base, postsub, postsup, (mprescripts, presub, presup)*
        if not kids:
            return ''
        b = base(kids[0], ctx, script)
        rest = kids[1:]
        pre = ''
        if any(k.name == 'mprescripts' for k in rest):
            i = next(i for i, k in enumerate(rest) if k.name == 'mprescripts')
            post, pres = rest[:i], rest[i + 1:]
        else:
            post, pres = rest, []
        def pair(seq):
            sub = conv(seq[0], ctx, True) if len(seq) > 0 and seq[0].name != 'none' else ''
            sup = conv(seq[1], ctx, True) if len(seq) > 1 and seq[1].name != 'none' else ''
            return sub, sup
        sub, sup = pair(post)
        if sub:
            b += '_' + grp(sub)
        if sup:
            b += '^' + grp(sup)
        psub, psup = pair(pres)
        if psub or psup:
            b = '{' + (('_' + grp(psub)) if psub else '') + (('^' + grp(psup)) if psup else '') + '}' + b
        return b
    if t in ('semantics',):
        return conv_children([c for c in kids if c.name not in ('annotation-xml', 'annotation')], ctx, script)
    if t in ('none', 'mprescripts', 'maligngroup', 'malignmark'):
        return ''
    UNHANDLED.append(t)
    return conv_children(kids, ctx, script)


def is_limit_op(n):
    text = n.get_text().strip()
    if text in LIMIT_OPS:
        return True
    if n.name in ('mi', 'mo', 'mtext') and text in FUNCS:
        return True
    return False


def base(b, ctx, script):
    s = conv(b, ctx, script)
    if b.name in ('mrow',):
        return '{' + s + '}'
    return s if len(s) <= 1 or (s.startswith('\\') and ' ' not in s.strip()) else '{' + s + '}'


def tidy(s):
    return re.sub(r'\s+', ' ', s).strip()


def mathml_to_latex(math_el, display=False):
    return tidy(conv(math_el, Ctx(display)))
