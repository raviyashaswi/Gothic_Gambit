param($piece, $outDir)
Add-Type -ReferencedAssemblies System.Drawing -TypeDefinition @"
using System; using System.Drawing; using System.Drawing.Drawing2D; using System.Drawing.Imaging;
public static class Icons {
  static Rectangle BBox(Bitmap b) { int x0=b.Width,y0=b.Height,x1=-1,y1=-1;
    for (int y=0;y<b.Height;y++) for (int x=0;x<b.Width;x++) if (b.GetPixel(x,y).A>40){ if(x<x0)x0=x; if(x>x1)x1=x; if(y<y0)y0=y; if(y>y1)y1=y; }
    return new Rectangle(x0,y0,x1-x0+1,y1-y0+1); }
  static GraphicsPath Round(RectangleF r, float rad) { var p=new GraphicsPath(); float d=rad*2;
    p.AddArc(r.X,r.Y,d,d,180,90); p.AddArc(r.Right-d,r.Y,d,d,270,90); p.AddArc(r.Right-d,r.Bottom-d,d,d,0,90); p.AddArc(r.X,r.Bottom-d,d,d,90,90); p.CloseFigure(); return p; }
  static void Glow(Graphics g, float cx, float cy, float r, Color c) {
    var p=new GraphicsPath(); p.AddEllipse(cx-r,cy-r,2*r,2*r);
    using (var br=new PathGradientBrush(p)) { br.CenterColor=c; br.SurroundColors=new[]{Color.FromArgb(0,c)}; g.FillPath(br,p); } }
  static void Q(Graphics g){ g.SmoothingMode=SmoothingMode.AntiAlias; g.InterpolationMode=InterpolationMode.HighQualityBicubic; g.PixelOffsetMode=PixelOffsetMode.HighQuality; g.CompositingQuality=CompositingQuality.HighQuality; }
  // Full-bleed app icon: obsidian, soft gold glow, thin gold ring, whole piece within 'fill' of the height.
  public static void App(string piece, string outPath, int S, float fill, bool ring) {
    using (var src=new Bitmap(piece)) using (var o=new Bitmap(S,S,PixelFormat.Format32bppArgb)) using (var g=Graphics.FromImage(o)) { Q(g);
      using (var bg=new LinearGradientBrush(new Rectangle(0,0,S,S), Color.FromArgb(255,26,30,40), Color.FromArgb(255,9,11,16), 90f)) g.FillRectangle(bg,0,0,S,S);
      Glow(g, S*0.5f, S*0.5f, S*0.46f, Color.FromArgb(70,233,207,134));
      if (ring) { float rr=S*0.4f; using (var pen=new Pen(Color.FromArgb(150,201,171,104), Math.Max(1.5f,S*0.008f))) g.DrawEllipse(pen, S*0.5f-rr, S*0.5f-rr, 2*rr, 2*rr); }
      var b=BBox(src); float h=S*fill, w=b.Width*h/b.Height;
      g.DrawImage(src, new RectangleF((S-w)/2, (S-h)/2+S*0.01f, w, h), b, GraphicsUnit.Pixel);
      o.Save(outPath, ImageFormat.Png); } }
  // Tab favicon: rounded obsidian tile with gold edge, cropped to the upper part of the piece so it reads when tiny.
  public static void Fav(string piece, string outPath, int S, float crop) {
    using (var src=new Bitmap(piece)) using (var o=new Bitmap(S,S,PixelFormat.Format32bppArgb)) using (var g=Graphics.FromImage(o)) { Q(g);
      var tile=new RectangleF(0.5f,0.5f,S-1f,S-1f); var path=Round(tile, S*0.22f);
      using (var bg=new LinearGradientBrush(new Rectangle(0,0,S,S), Color.FromArgb(255,30,34,46), Color.FromArgb(255,10,12,18), 90f)) g.FillPath(bg,path);
      g.SetClip(path);
      Glow(g, S*0.5f, S*0.45f, S*0.5f, Color.FromArgb(60,233,207,134));
      var b=BBox(src); var c=new Rectangle(b.X, b.Y, b.Width, (int)(b.Height*crop));
      float pad=S*0.08f, avail=S-2*pad; float sc=Math.Min(avail/c.Width, (S-pad)/c.Height); float w=c.Width*sc, h=c.Height*sc;
      g.DrawImage(src, new RectangleF((S-w)/2, S-h, w, h), c, GraphicsUnit.Pixel);
      g.ResetClip();
      using (var pen=new Pen(Color.FromArgb(255,201,171,104), Math.Max(1f,S*0.045f))) g.DrawPath(pen, Round(new RectangleF(S*0.025f,S*0.025f,S*0.95f,S*0.95f), S*0.2f));
      o.Save(outPath, ImageFormat.Png); } }
}
"@
[Icons]::App($piece, "$outDir\icon-180.png", 180, 0.72, $true)
[Icons]::App($piece, "$outDir\icon-192.png", 192, 0.72, $true)
[Icons]::App($piece, "$outDir\icon-512.png", 512, 0.72, $true)
[Icons]::App($piece, "$outDir\icon-maskable-512.png", 512, 0.56, $false)
[Icons]::Fav($piece, "$outDir\favicon-32.png", 32, 0.78)
[Icons]::Fav($piece, "$outDir\favicon-64.png", 64, 0.78)
"done"
