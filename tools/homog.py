import numpy as np
def fit_h(src, dst):
    """DLT homography src->dst (Nx2 each), least squares, normalized."""
    src = np.asarray(src, float); dst = np.asarray(dst, float)
    def norm(p):
        m = p.mean(0); s = np.sqrt(2) / np.mean(np.linalg.norm(p - m, axis=1))
        T = np.array([[s, 0, -s * m[0]], [0, s, -s * m[1]], [0, 0, 1]]); return T
    Ts, Td = norm(src), norm(dst)
    sh = (Ts @ np.c_[src, np.ones(len(src))].T).T; dh = (Td @ np.c_[dst, np.ones(len(dst))].T).T
    A = []
    for (x, y, _), (u, v, _) in zip(sh, dh):
        A.append([-x, -y, -1, 0, 0, 0, u * x, u * y, u]); A.append([0, 0, 0, -x, -y, -1, v * x, v * y, v])
    _, _, Vt = np.linalg.svd(np.array(A)); H = Vt[-1].reshape(3, 3)
    H = np.linalg.inv(Td) @ H @ Ts; return H / H[2, 2]
def apply_h(H, pts):
    pts = np.asarray(pts, float); p = np.c_[pts, np.ones(len(pts))] @ H.T; return p[:, :2] / p[:, 2:3]
