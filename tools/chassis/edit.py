"""Assemble the original Blender studies and an original synthesized score."""
from pathlib import Path
import numpy as np, wave, json,subprocess,sys
from datetime import datetime
import imageio_ffmpeg
tmp=Path('.work/chassis');out=Path('docs/chassis')
exe=imageio_ffmpeg.get_ffmpeg_exe()
def stamp(x):
    with (tmp/'time.csv').open('a') as f:f.write(datetime.now().astimezone().isoformat()+','+x+'\n')
# First layout, revised layout, kinematic inspection, assembly cut.
paths=[tmp/p/('%04d.png'%i) for p,a,b in [('frames',1,144),('framesB',40,144),('motion',1,96),('framesB',145,432)] for i in range(a,b+1)]
N=len(paths);seconds=N/24
shots=[(0,'01    /    MX-5   •   NA','Locate the hardpoints'),(40,'02    /    FIRST FRAME','Size the load paths'),
       (104,'03    /    STRESS MAP','Check all 12 load cases'),(144,'04    /    REVISION','Reroute the shock towers'),
       (209,'05    /    SECOND PASS','Check the revised frame'),(249,'06    /    DROOP TEST','Spring overlap   /   2.7 mm'),
       (297,'07    /    46 mm ARM','Minimum gap   /   5.3 mm'),(345,'08    /    ASSEMBLY','Join the frame modules'),
       (402,'09    /    ROLLING CHASSIS','Install the running gear'),(466,'10    /    BODYWORK','Fit the cabin and panels'),
       (552,'11    /    DESIGN X3D','67.5 kg lighter in the beam model')]
def clock(i):
    n=round(i*100/24)
    return '0:00:%02d.%02d'%(n//100,n%100)
ass="""[Script Info]
ScriptType: v4.00+
PlayResX: 1280
PlayResY: 720
ScaledBorderAndShadow: yes
[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Heading,Segoe UI,28,&H00FFFFFF,&H000000FF,&H4D0A1014,&H7D0A1014,-1,0,0,0,100,100,0,0,1,0,1,1,43,20,23,1
Style: Eyebrow,Segoe UI,16,&H00A0EEFF,&H000000FF,&H00000000,&H00000000,-1,0,0,0,100,100,1,0,1,0,0,1,44,20,57,1
Style: Brand,Segoe UI,15,&H00F9F9F9,&H000000FF,&H00000000,&H00000000,-1,0,0,0,100,100,1,0,1,0,0,3,44,40,31,1
[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
"""
for i,(a,k,v) in enumerate(shots):
    end=shots[i+1][0] if i+1<len(shots) else N
    for sty,label in [('Eyebrow',k),('Heading',v)]:
        ass+='Dialogue: 1,'+clock(a)+','+clock(end)+','+sty+r',,0,0,0,,{\fad(100,110)}'+label+'\n'
ass+='Dialogue: 1,0:00:00.00,'+clock(N)+',Brand,,0,0,0,,NA  /  01      •      CONCEPT STUDY\n'
(tmp/'cut.ass').write_text(ass,encoding='utf-8-sig')
sr=48000;t=np.arange(round(seconds*sr))/sr;mix=np.zeros((len(t),2));rng=np.random.default_rng(535)
def tone(at,dur,pitch,vol,decay=3.,pan=0,harm=.17):
    a=round(at*sr);x=t[a:a+int(sr*dur)]-at
    f=440*2**((pitch-69)/12)
    ph=x*2*np.pi*f
    m=(np.sin(ph)+harm*np.sin(ph*2+.2)+harm*.5*np.sin(ph*3.003))*np.exp(-decay*x)*np.clip(90*x,0,1)*np.clip((dur-x)*10,0,1)
    mix[a:a+len(x)]+=np.outer(m,[1-pan,1+pan])*vol
beat=.5
for i in range(52):
    a=i*beat;root=[38,34,41,36][(i//4)%4]
    tone(a,.64,root,.118,4.7)
    if i%4==0:
        for j,k in enumerate([12,19,24,26]):
            tone(a+j*.022,2.52,root+k,.029,1.15,(j-1.5)*.24)
    for n in range(2 if i>=6 else 1):
        m=[12,19,26,31,24,31,26,19][(i*2+n)%8]
        tone(a+.25*n,.53,root+m,.052,6.8,-.25 if n==0 else .25,.35)
        tone(a+.25*n+.375,.45,root+m,.019,7.,.55 if n==0 else -.55)
    if i>=4:
        start=int(a*sr);x=np.arange(int(.33*sr))/sr
        k=np.sin(2*np.pi*(51*x+1.6*(1-np.exp(-43*x))))*np.exp(-14*x)
        mix[start:start+len(x)]+=k[:,None]*.32
        if i%2==1:
            noise=rng.normal(size=len(x));v=np.diff(noise,prepend=0)*np.exp(-21*x)*.036
            mix[start:start+len(x)]+=v[:,None]
        h=rng.normal(size=len(x));hat=np.diff(h,prepend=0)*np.exp(-57*x)*.018
        mix[start+12000:start+12000+len(x)]+=hat[:,None]
tone(25,1.34,38,.22,2.)
mix*=np.minimum(1,t/.35)[:,None]*np.minimum(1,(seconds-t)/1.1)[:,None]
with wave.open(str(tmp/'score.wav'),'w') as f:
    f.setparams((2,2,sr,0,'NONE','NONE'));f.writeframes(np.int16(np.tanh(mix*1.35)*29000).tobytes())
if 'test' in sys.argv:
    paths=[tmp/'framesB/0109.png']*12
    video=tmp/'test.mp4'
else:video=out/'NA01.mp4'
assert all(p.is_file() and p.stat().st_size>10000 for p in paths)
cmd=[exe,'-loglevel','error','-y','-f','image2pipe','-framerate','24','-vcodec','png','-i','-','-i',str(tmp/'score.wav'),'-vf',r'drawbox=x=0:y=632:w=iw:h=88:color=0x0C161F@0.88:t=fill,drawbox=x=0:y=632:w=12:h=88:color=0xFB542B:t=fill,ass=.work/chassis/cut.ass,fade=in:n=8,fade=out:s=620:n=13','-pix_fmt','yuv420p','-c:v','libx264','-threads','10','-crf','16','-preset','fast','-c:a','aac','-b:a','192k','-movflags','+faststart','-shortest',str(video)]
proc=subprocess.Popen(cmd,stdin=subprocess.PIPE)
for p in paths:proc.stdin.write(p.read_bytes())
proc.stdin.close()
assert proc.wait()==0
subprocess.run([exe,'-v','error','-xerror','-i',str(video),'-f','null','-'],check=True)
print(video,imageio_ffmpeg.count_frames_and_secs(str(video)))
if 'test' not in sys.argv:
    assert imageio_ffmpeg.count_frames_and_secs(str(video))[0]==N
    stamp('Encoded and decoded all '+str(N)+' video frames with stereo audio')
