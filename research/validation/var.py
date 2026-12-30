import sys; sys.path.insert(0,'/home/claude/kal'); from eng import *
D=pd.read_pickle('D.pkl'); S=pd.read_pickle('/home/claude/tick/S.pkl')
print('A. formula: spread of the final minute average, per unit of 1-second variance')
for left in(780,600,480,300,120,90,60,45,30,15,5):
    if left>=60: v=left-60+ (61*121)/(6*60); q=left-40
    else:
        k=left; v=sum((j)**2 for j in range(1,k+1))/3600; q=left**3/3/3600
    print(f'  {left:3d}s left: exact for 60 one-second readings {v:8.3f}, model uses {q:8.3f} ({100*(math.sqrt(q/v)-1):+.2f}% on the spread); spot variance {left} -> spread too wide by {100*(math.sqrt(left/v)-1):.0f}%')
z=np.linspace(-3,3,6001)
for left in(780,600,480,300,120,60): 
    r=math.sqrt((left-40)/left); g=100*np.abs(ndtr(z)-ndtr(z*r)); print(f'  {left}s left: using spot variance would move the chance by at most {g.max():.2f} points, typically {np.mean(100*np.abs(ndtr(np.random.default_rng(1).normal(size=20000))-ndtr(r*np.random.default_rng(1).normal(size=20000)))):.2f}')
print('B. real windows: (closing average - our price - index gap) in units of the model spread. 1.00 = right')
for nm,k in(('Sep-Oct',D.set.isin(['sep','sepoct'])),('Dec 7-29',D.set.isin(['dec1','dec2']))):
    d=D[k]
    for s in(120,300,420,600):
        for L in(4,0):
            x=((d.final-d[f'sp{s}']-d.basis)/(d[f'sg{s}_{L}']*math.sqrt((900-s-40)/60))).dropna(); 
            if L==0: x2=x
            else: x1=x
        spot=(d[f'sp{s}']).notna(); print(f'  {nm} {s//60} min in: n {len(x1)}, spread ratio stale {x1.std():.3f} fresh {x2.std():.3f}, robust (middle 68%) stale {(x1.quantile(.84)-x1.quantile(.16))/2:.3f} fresh {(x2.quantile(.84)-x2.quantile(.16))/2:.3f}, mean {x1.mean():+.3f}')
