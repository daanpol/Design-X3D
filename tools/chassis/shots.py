if mode=='parts':
    show(lambda k:k in ['Cell','Arch']);view((2.5,3.8,2.6),(0,0,.47),56);render('cell',1400,920,36,out)
    show(lambda k:k=='Front');view((3.7,1.8,1.72),(1.2,0,.35),55);render('cradle',1400,920,36,out)
    show(lambda k:k=='Knuckle FL');view((1.658,1.116,.488),(1.148,.67,.284),41);render('upright',1320,840,44,out)
    show(lambda k:k=='Wishbones FL');view((1.5,1.48,.78),(.996,.48,.276),47);render('links',1320,840,44,out)
    show(lambda k:k.endswith(' FL') and not k.startswith('Wheel'));view((2.56,1.58,1.1),(1.0,.515,.347),68);render('corner-wide',1400,920,44,out)
elif mode=='sweep':build('sweep')
elif mode=='skeleton':
    show(frame);view((4.7,5.72,3.54),(0,0,.36),63);render('first',1380,790,10)
elif mode=='preview':
    show(lambda k:roll(k) or k in ('Cabin','Mechanical','Floor','Paint','Screen','Trim'))
    view((5.15,5.3,1.72),(.16,0,.421),56);render('preview2',1376,774,14)
    show(roll);view((4.86,5.72,4.1),(0,0,.35),65);render('rolling',1450,820,10)
else:build('director')
