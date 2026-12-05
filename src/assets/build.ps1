param($srcDir, $pawn, $outDir, [int]$OUT = 384)
Add-Type -ReferencedAssemblies System.Drawing -Path "$PSScriptRoot\Pieces.cs"
$names=@{K='king';Q='queen';B='bishop';N='knight';R='rook'}
$imgs=@{}
foreach($s in 'w','b'){ foreach($k in $names.Keys){ $imgs["$s$k"]=[Img]::Load("$srcDir\$s$($k)_$($names[$k]).png") } }
$wp=[Img]::Load($pawn); [Pieces]::MatteTwo($wp, 0.812,0.81,0.808, 0.392,0.392,0.416, 0.075); [Pieces]::Posterize($wp, 0.045, [float[]]@(0.22,0.78), [float[]]@(0.737,0.769,0.8, 0.92,0.93,0.945, 0.99,0.99,0.995), 9, 10); [Pieces]::SoftenInterior($wp, 7, 0.56,0.59,0.62, 0.17,0.185,0.21, 10, 0.737,0.769,0.8); $imgs['wP']=$wp
$bp=[Img]::Load($pawn); [Pieces]::MatteTwo($bp, 0.812,0.81,0.808, 0.392,0.392,0.416, 0.075); [Pieces]::Posterize($bp, 0.1, [float[]]@(0.3,0.82), [float[]]@(0.2,0.215,0.235, 0.27,0.29,0.315, 0.37,0.39,0.42), 9, 0); [Pieces]::SoftenInterior($bp, 7, 0.16,0.17,0.19, 0.06,0.065,0.075, 10, 0.2,0.215,0.235); $imgs['bP']=$bp
$box=@{}; foreach($n in $imgs.Keys){ $box[$n]=[Pieces]::BBox($imgs[$n]) }
# Same pedestal width for every piece (pawn slightly smaller), like a real set.
$baseRel=@{K=1.0;Q=1.0;B=1.0;N=1.0;R=1.0;P=0.84}
$bw=@{}; foreach($n in $imgs.Keys){ $bw[$n]=[Pieces]::BaseWidth($imgs[$n],$box[$n]) }
# Height each piece gets per unit, from its pedestal; then pairs share the average and the pawn is 80% of the king.
$hu=@{}; foreach($n in $imgs.Keys){ $b=$box[$n]; $hu[$n]=($b[3]-$b[1]+1)*$baseRel[$n.Substring(1,1)]/$bw[$n] }
$th=@{}; foreach($k in 'K','Q','B','N','R'){ $th[$k]=($hu["w$k"]+$hu["b$k"])/2 }
$th['P']=$th['K']*0.72
$need=0; foreach($n in $imgs.Keys){ $b=$box[$n]; $w=$b[2]-$b[0]+1; $h=$b[3]-$b[1]+1; $t=$th[$n.Substring(1,1)]; $m=[Math]::Max($t,$w*$t/$h); if($m -gt $need){$need=$m} }
$S=($OUT-12)/$need
foreach($n in $imgs.Keys){
  $b=$box[$n]; $h=$b[3]-$b[1]+1; $si=$S*$th[$n.Substring(1,1)]/$h
  $o=[Pieces]::Place($imgs[$n],$b,$OUT,$si)
  if($n.Substring(1,1) -ne 'P'){ if($n.StartsWith('w')){ [Pieces]::TrimBase($o, 0.45, 0.16) } else { [Pieces]::TrimBase($o, 0.13, 0.16) } }
  if($n.StartsWith('w')){ [Pieces]::Finish($o, 0.07,0.08,0.10, 4, 3, 0.6) } else { [Pieces]::Finish($o, 0.035,0.04,0.05, 4, 3, 0.6) }
  $bmp=$o.ToBitmap(); $bmp.Save("$outDir\$n.png",[System.Drawing.Imaging.ImageFormat]::Png); $bmp.Dispose()
  "$n base $($bw[$n]) h $h -> height $([Math]::Round($h*$si)) width $([Math]::Round(($b[2]-$b[0]+1)*$si))"
}
