# Figure specs: Section 13.1 Vectors in the Plane

All figures are interactive (`\interactivefigure`), 2D, on a single SVG panel
with a labeled coordinate grid unless noted. Module path:
`figures/interactive/ch13/fig-13-1-N.js`. Designed from scratch for this text;
no figure ideas taken from the reference source. Grid snapping to integer (or
0.5) coordinates is recommended for every draggable point so readouts stay
clean. Each figure should include a Reset control and a static PNG fallback.
Captions in the .tex are plain text (the pipeline escapes captions, so no math).

## fig-13-1-1: Equal arrows (13.1.1 Basic Vector Operations)
- **Shows:** One vector drawn as an arrow on a grid window of about [-6, 6] x [-6, 6], with a few faint "ghost" copies of the same vector elsewhere in the plane. Readout: "3 right, 2 up", i.e. the horizontal and vertical runs, in words, not components yet.
- **Controls:**
  - Draggable *body* (grab the arrow's middle) translates the whole arrow; runs stay fixed.
  - Draggable *head* changes the vector; all ghost copies update to stay equal.
  - Checkbox "Show equal copies" (default on).
  - Reset.
- **Teaching point:** position is not part of a vector; only how far and which way.

## fig-13-1-2: Scalar multiple (13.1.2 Scalar Multiplication)
- **Shows:** Vector v (tail at origin, curve1 color) and c·v (curve2 color) drawn along the same line, with a dashed line through the origin along v's direction. Readouts: c, length of v, length of c·v, and the text "same direction", "opposite direction" or "zero vector".
- **Controls:**
  - Draggable head of v (init (2, 1)).
  - Slider c in [-3, 3], step 0.1, init 1.5.
  - Animator option on c (bounce between -3 and 3) so students can watch the flip through zero.
  - Reset.

## fig-13-1-3: Sum and difference (13.1.3 Vector Addition and Subtraction)
- **Shows:** Vectors u and v from a common tail at the origin, plus the constructed result.
- **Controls:**
  - Draggable heads of u (init (3, 1)) and v (init (1, 2)).
  - Setter (3-way toggle) "Tip-to-tail" / "Parallelogram" / "Difference":
    - Tip-to-tail: a translated copy of v starts at u's head; u + v drawn from the origin.
    - Parallelogram: both translated copies drawn dashed, the u + v diagonal highlighted.
    - Difference: u - v drawn from v's head to u's head, plus an optional faint copy of -v added tip to tail to u.
  - Checkbox "Show v + u route too" (tip-to-tail mode: draws the other route around the parallelogram to show commutativity).
  - Reset.

## fig-13-1-4: Components from two points (13.1.4 Vector Components)
- **Shows:** Points P and Q with the arrow PQ; dashed horizontal and vertical legs labeled with their signed lengths (x2 - x1 and y2 - y1); a faint copy of the same vector in standard position at the origin, its head marked as a point. Readout: the component form, with the "head minus tail" subtraction shown.
- **Controls:**
  - Draggable P (init (-3, 2)) and Q (init (2, -1)), snapped to the integer grid.
  - Checkbox "Show standard-position copy" (default on).
  - Button "Swap P and Q" (shows the vector reverse and its components change sign).
  - Reset.

## fig-13-1-5: Magnitude as a hypotenuse (13.1.5 Magnitude)
- **Shows:** A vector in standard position with its right-triangle legs (|a| and |b| labeled) and the length readout sqrt(a^2 + b^2) with numbers substituted.
- **Controls:**
  - Draggable head (init (4, 3)).
  - Checkbox "Show circle of equal length": draws the circle of radius equal to the current length, centered at the origin, with a few sample vectors of the same length on it.
  - Optional slider "radius" (0.5 to 6) active only when the circle is shown, to explore which integer points lie on it (for example radius 5 passes through (3, 4), (5, 0) and (-4, 3)).
  - Reset.

## fig-13-1-6: Linear combination builder (13.1.6 Vector Operations in Terms of Components)
- **Shows:** u and v from the origin; the combination a·u + b·v built tip to tail (a·u from the origin, then b·v from its head) with the result arrow. Readouts: the components of a·u, b·v, and their sum, written as a componentwise sum.
- **Controls:**
  - Draggable heads of u (init (2, -1)) and v (init (1, 2)).
  - Slider a in [-3, 3], step 0.5, init 2.
  - Slider b in [-3, 3], step 0.5, init 1.
  - Checkbox "Show skewed grid": draws the lattice of points m·u + n·v for integers m and n.
  - Reset.

## fig-13-1-7: Normalizing and direction angle (13.1.7 Unit Vectors)
- **Shows:** The unit circle, a vector v from the origin, and its normalized copy v/|v| ending on the circle (highlight color). An arc marks the direction angle theta from the positive x-axis. Readouts: |v|, theta in degrees (0 to 360), and the unit vector as (cos theta, sin theta) with decimals.
- **Controls:**
  - Draggable head of v (init (-3, 4)).
  - Checkbox "Show i and j": draws i and j and splits v into a·i + b·j (dashed).
  - Slider "length L" in [0, 6], init 1: draws L·v/|v| to show rescaling along the same ray.
  - Reset.

## fig-13-1-8: Associativity of addition (13.1.8 Properties of Vector Operations)
- **Shows:** Three vectors u, v, w chained tip to tail from the origin, ending at the point u + v + w.
- **Controls:**
  - Draggable heads of u (init (2, 0)), v (init (1, 2)), w (init (-2, 1)). Drag handles sit at the vector heads in a "parts" inset or at the chain's joints.
  - Setter "(u + v) + w" / "u + (v + w)": highlights the partial sum u + v, or v + w, as a dashed arrow; the final arrow is identical in both modes.
  - Checkbox "Shuffle order": cycles the chain order (u, v, w), then (w, u, v), etc., to show the endpoint never changes.
  - Reset.

## fig-13-1-9: Drone in wind (13.1.9 Applications, velocity)
- **Shows:** Compass-oriented panel (east = +x, north = +y), scale in m/s. Air velocity (curve1), wind velocity drawn from its head (curve2), ground velocity from the origin (highlight). A faint drone icon or dot traces the ground track. Readouts: ground speed and ground direction angle, plus the drift angle between aim and track.
- **Controls:**
  - Slider airspeed in [0, 20] m/s, init 12.
  - Slider heading in [0, 360] degrees, init 60.
  - Slider wind speed in [0, 12] m/s, init 5.
  - Slider wind direction (direction the wind blows toward) in [0, 360] degrees, init 270 (toward south).
  - Button "Aim for due north": sets the heading that makes the ground track due north when possible (shows a message when the wind is too strong).
  - Reset.

## fig-13-1-10: Sign hanging from two cables (13.1.10 Applications, forces)
- **Shows:** Two panels. Left ("scene"): a sign hanging from two cables anchored to a beam, with cable angles alpha (left) and beta (right) above the horizontal, and force arrows T1, T2, W drawn at the hanging point, lengths to scale. Right ("force triangle"): T1, T2, W placed tip to tail, closing into a triangle, which is the visual proof that the sum is zero. Readouts: T1 and T2 in newtons, computed from equilibrium.
- **Controls:**
  - Slider alpha in [10, 80] degrees, init 30.
  - Slider beta in [10, 80] degrees, init 60.
  - Slider weight W in [50, 400] N, init 200.
  - Checkbox "Show components": dashes the horizontal and vertical components of T1 and T2, with matching horizontal parts visibly equal.
  - Reset.
- **Formula for the module:** T1 = W·cos(beta)/sin(alpha + beta), T2 = W·cos(alpha)/sin(alpha + beta).
