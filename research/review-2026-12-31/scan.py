import numpy as np,math
from scipy.stats import norm
se=.37/1.96; z=.73/se; p=norm.sf(z); print('z',round(z,2),'one-sided p',p)
rng=np.random.default_rng(1)
for n,l in((1,'one written test'),(28,'28 markets'),(135,'27 markets x 5 bets'),(270,'270 price-minute spots on Bitcoin'),(405,'both scans, all as if independent')):
    m=rng.standard_normal((20000,n)).max(1); print(f'{l:40s} best of {n:3d} with no edge: typical {np.median(m)*se:+.2f}¢, 95th {np.quantile(m,.95)*se:+.2f}¢, chance of +0.73 or more {1-(1-p)**n:.2%}')
w=1.60;sw=1.04/1.96;s7=.40/1.96; print('seven without WTI z',round(.59/s7,2),'p',norm.sf(.59/s7),'times 28',1-(1-norm.sf(.59/s7))**28,'times 4 groups',1-(1-norm.sf(.59/s7))**4)
for sd in(.2,.3,.4,.6): print('shrink with prior spread',sd,round(.73*sd**2/(sd**2+se**2),2),'seven only',round(.59*sd**2/(sd**2+s7**2),2))
r=[1.60,1.23,.84,.78,.62,.54,.22,.22]; e=[1.04,1.16,1.32,1.12,1.0,1.0,.96,.97]; v=[(x/1.96)**2 for x in e]; m=sum(a/b for a,b in zip(r,v))/sum(1/b for b in v); print('spread between markets chi2',round(sum((a-m)**2/b for a,b in zip(r,v)),1),'on 7')
for n in(4600,): 
    s=17.0/math.sqrt(n); print('range at',n,round(1.96*s,2)); 
    for t in(0,.3,.5,.73): print(' true',t,'chance to pass >range',round(norm.sf((1.96*s-t)/s),2))
