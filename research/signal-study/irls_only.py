import numpy as np
def irls(B,y):
    g=np.zeros(B.shape[1])
    for _ in range(15):
        h=1/(1+np.exp(-B@g)); w=h*(1-h); g+=np.linalg.solve((B*w[:,None]).T@B+1e-9*np.eye(len(g)),B.T@(y-h))
    return g
