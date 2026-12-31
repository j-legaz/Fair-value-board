import calendar,time
def ts(s): h,_,f=s.rstrip('Z').partition('.'); return calendar.timegm(time.strptime(h,'%Y-%m-%dT%H:%M:%S'))+(float('0.'+f) if f else 0.)
