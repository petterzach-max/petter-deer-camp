"""Refine hand-map -> USGS homography by maximizing normalized cross-correlation of blurred grayscale."""
import sys, json, numpy as np
from PIL import Image, ImageFilter
from scipy.optimize import minimize
from scipy.ndimage import map_coordinates
sys.path.insert(0, "tools"); from homog import apply_h
H0 = np.load(sys.argv[1]); out = sys.argv[2]
DS = 2  # work at half resolution of USGS
hand = Image.open("private/hand-map.webp").convert("L").filter(ImageFilter.GaussianBlur(3))
usgs = Image.open("private/georef/usgs_z16.png").convert("L").filter(ImageFilter.GaussianBlur(2))
hA = np.asarray(hand, float); uA = np.asarray(usgs, float)
# sample grid in USGS space over the hand map's interior (avoid margins, Google logo, legend)
inner = np.array([[60, 60], [1480, 60], [1480, 1470], [60, 1470]], float)
poly = apply_h(H0, inner)
xs = np.arange(poly[:, 0].min(), poly[:, 0].max(), DS); ys = np.arange(poly[:, 1].min(), poly[:, 1].max(), DS)
X, Y = np.meshgrid(xs, ys); U = np.c_[X.ravel(), Y.ravel()]
uv = map_coordinates(uA, [U[:, 1], U[:, 0]], order=1)
def hand_samples(H):
    Hi = np.linalg.inv(H); p = apply_h(Hi, U)
    ok = (p[:, 0] > 60) & (p[:, 0] < 1480) & (p[:, 1] > 60) & (p[:, 1] < 1470)
    ok &= ~((p[:, 0] > 830) & (p[:, 0] < 1170) & (p[:, 1] > 1460))  # Google logo
    return map_coordinates(hA, [p[:, 1], p[:, 0]], order=1), ok
def ncc(a, b):
    a = a - a.mean(); b = b - b.mean(); return (a * b).sum() / np.sqrt((a * a).sum() * (b * b).sum())
# parametrize as perturbation of the 4 corner points (pixels in USGS space) -> well conditioned
from homog import fit_h
corners_h = inner
def H_of(d):
    return fit_h(corners_h, apply_h(H0, corners_h) + d.reshape(4, 2))
def f(d):
    H = H_of(d); hv, ok = hand_samples(H); return -ncc(hv[ok], uv[ok])
print("NCC start", -f(np.zeros(8)))
r = minimize(f, np.zeros(8), method="Powell", options={"xtol": 0.2, "ftol": 1e-5, "maxfev": 4000})
print("NCC end", -r.fun, "corner shifts (usgs px):", np.round(r.x.reshape(4, 2), 1).tolist())
np.save(out, H_of(r.x))
