using System; using System.Collections.Generic; using System.Drawing; using System.Drawing.Drawing2D; using System.Drawing.Imaging; using System.Runtime.InteropServices;

public class Img {
  public int W, H; public float[] R, G, B, A;
  public Img(int w, int h) { W=w; H=h; R=new float[w*h]; G=new float[w*h]; B=new float[w*h]; A=new float[w*h]; }
  public static Img Load(string p) {
    using (var t = new Bitmap(p)) using (var bmp = new Bitmap(t)) {
      var img = new Img(bmp.Width, bmp.Height);
      var d = bmp.LockBits(new Rectangle(0,0,bmp.Width,bmp.Height), ImageLockMode.ReadOnly, PixelFormat.Format32bppArgb);
      var px = new byte[d.Stride*bmp.Height]; Marshal.Copy(d.Scan0, px, 0, px.Length); bmp.UnlockBits(d);
      for (int y=0;y<img.H;y++) for (int x=0;x<img.W;x++) { int o=y*d.Stride+x*4, i=y*img.W+x;
        img.B[i]=px[o]/255f; img.G[i]=px[o+1]/255f; img.R[i]=px[o+2]/255f; img.A[i]=px[o+3]/255f; }
      return img;
    }
  }
  public Bitmap ToBitmap() {
    var bmp = new Bitmap(W, H, PixelFormat.Format32bppArgb);
    var d = bmp.LockBits(new Rectangle(0,0,W,H), ImageLockMode.WriteOnly, PixelFormat.Format32bppArgb);
    var px = new byte[d.Stride*H];
    for (int y=0;y<H;y++) for (int x=0;x<W;x++) { int o=y*d.Stride+x*4, i=y*W+x;
      px[o]=C(B[i]); px[o+1]=C(G[i]); px[o+2]=C(R[i]); px[o+3]=C(A[i]); }
    Marshal.Copy(px,0,d.Scan0,px.Length); bmp.UnlockBits(d); return bmp;
  }
  static byte C(float v) { return (byte)Math.Max(0, Math.Min(255, (int)Math.Round(v*255))); }
}

public static class Pieces {
  // Remove an opaque dark background by flood-filling from the border.
  public static void Matte(Img im) {
    var rs=new List<float>(); var gs=new List<float>(); var bs=new List<float>();
    for (int x=0;x<im.W;x++) foreach (int y in new[]{2, im.H-3}) { int i=y*im.W+x; rs.Add(im.R[i]); gs.Add(im.G[i]); bs.Add(im.B[i]); }
    for (int y=0;y<im.H;y++) foreach (int x in new[]{2, im.W-3}) { int i=y*im.W+x; rs.Add(im.R[i]); gs.Add(im.G[i]); bs.Add(im.B[i]); }
    rs.Sort(); gs.Sort(); bs.Sort();
    float br=rs[rs.Count/2], bg=gs[gs.Count/2], bb=bs[bs.Count/2];
    int N=im.W*im.H; var bgm=new bool[N]; var st=new Stack<int>();
    Func<int,float> dist = i => Math.Max(Math.Abs(im.R[i]-br), Math.Max(Math.Abs(im.G[i]-bg), Math.Abs(im.B[i]-bb)));
    for (int i=0;i<N;i++){ int x=i%im.W, y=i/im.W; if (x<2||y<2||x>=im.W-2||y>=im.H-2) bgm[i]=true; }
    for (int x=2;x<im.W-2;x++){ st.Push(2*im.W+x); st.Push((im.H-3)*im.W+x); }
    for (int y=2;y<im.H-2;y++){ st.Push(y*im.W+2); st.Push(y*im.W+im.W-3); }
    while (st.Count>0) { int i=st.Pop(); if (bgm[i]) continue; float lum=0.3f*im.R[i]+0.59f*im.G[i]+0.11f*im.B[i]; if (dist(i) > 0.09f && lum > 0.3f) continue; bgm[i]=true;
      int x=i%im.W, y=i/im.W;
      if(x>0)st.Push(i-1); if(x<im.W-1)st.Push(i+1); if(y>0)st.Push(i-im.W); if(y<im.H-1)st.Push(i+im.W); }
    for (int i=0;i<N;i++) if (bgm[i]) im.A[i]=0;
  }
  // Mirror one half onto the other around x = axis2/2 so the figure faces straight ahead.
  public static void Symmetrize(Img im, int axis2, bool useRight) {
    int W=im.W;
    for (int y=0;y<im.H;y++) for (int x=0;x<W;x++) {
      int mx = axis2 - x; bool dst = useRight ? (2*x < axis2) : (2*x > axis2);
      if (!dst) continue; int i=y*W+x;
      if (mx<0||mx>=W) { im.A[i]=0; continue; }
      int j=y*W+mx; im.R[i]=im.R[j]; im.G[i]=im.G[j]; im.B[i]=im.B[j]; im.A[i]=im.A[j]; }
  }
  // Copy a round patch (centre sx,sy, radius r) from src to (dx,dy) on dst, feathered at the rim.
  public static void Patch(Img src, Img dst, float sx, float sy, float dx, float dy, float r) {
    int R=(int)Math.Ceiling(r)+1;
    for (int oy=-R;oy<=R;oy++) for (int ox=-R;ox<=R;ox++) {
      float d=(float)Math.Sqrt(ox*ox+oy*oy); if (d>r) continue;
      int tx=(int)Math.Round(dx)+ox, ty=(int)Math.Round(dy)+oy, fx=(int)Math.Round(sx)+ox, fy=(int)Math.Round(sy)+oy;
      if (tx<0||ty<0||tx>=dst.W||ty>=dst.H||fx<0||fy<0||fx>=src.W||fy>=src.H) continue;
      float k=Math.Min(1f, (r-d)/1.2f); int i=ty*dst.W+tx, j=fy*src.W+fx;
      dst.R[i]+= (src.R[j]-dst.R[i])*k; dst.G[i]+= (src.G[j]-dst.G[i])*k; dst.B[i]+= (src.B[j]-dst.B[i])*k; dst.A[i]+= (src.A[j]-dst.A[i])*k; }
  }
  // Remove dark drips/shadow under the pedestal: in the bottom band, drop dark pixels below the lowest body pixel of each column.
  public static void TrimBase(Img im, float bodyLum, float band) {
    int W=im.W,H=im.H; int y0=(int)(H*(1-band));
    for (int x=0;x<W;x++) {
      int low=-1;
      for (int y=H-1;y>=y0;y--){ int i=y*W+x; float l=0.3f*im.R[i]+0.59f*im.G[i]+0.11f*im.B[i]; if (im.A[i]>0.5f && l>bodyLum){ low=y; break; } }
      if (low<0) { bool above=false; for(int y=y0-1;y>=Math.Max(0,y0-6);y--) if(im.A[y*W+x]>0.5f) above=true; if (above) continue; for (int y=y0;y<H;y++) im.A[y*W+x]=0; continue; }
      for (int y=low+2;y<H;y++) im.A[y*W+x]=0;
    }
  }
  // Remove a two-colour (checkerboard) background by flood-filling from the border through pixels near either colour.
  public static void MatteTwo(Img im, float r1, float g1, float b1, float r2, float g2, float b2, float tol) {
    int N=im.W*im.H; var bgm=new bool[N]; var st=new Stack<int>();
    Func<int,bool> isBg = i => (Math.Max(Math.Abs(im.R[i]-r1), Math.Max(Math.Abs(im.G[i]-g1), Math.Abs(im.B[i]-b1))) < tol)
                            || (Math.Max(Math.Abs(im.R[i]-r2), Math.Max(Math.Abs(im.G[i]-g2), Math.Abs(im.B[i]-b2))) < tol);
    for (int x=0;x<im.W;x++){ st.Push(x); st.Push((im.H-1)*im.W+x); }
    for (int y=0;y<im.H;y++){ st.Push(y*im.W); st.Push(y*im.W+im.W-1); }
    while (st.Count>0) { int i=st.Pop(); if (bgm[i] || !isBg(i)) continue; bgm[i]=true; int x=i%im.W, y=i/im.W;
      if(x>0)st.Push(i-1); if(x<im.W-1)st.Push(i+1); if(y>0)st.Push(i-im.W); if(y<im.H-1)st.Push(i+im.W); }
    // The flood can leak inside through tiny outline gaps; only remove background that is truly outside the closed silhouette.
    var solid=new bool[N]; for (int i=0;i<N;i++) solid[i]=!bgm[i];
    var closed=Erode(Dilate(solid,im.W,im.H,8),im.W,im.H,8);
    var outside=new bool[N];
    for (int x=0;x<im.W;x++){ st.Push(x); st.Push((im.H-1)*im.W+x); }
    for (int y=0;y<im.H;y++){ st.Push(y*im.W); st.Push(y*im.W+im.W-1); }
    while (st.Count>0) { int i=st.Pop(); if (outside[i] || closed[i]) continue; outside[i]=true; int x=i%im.W, y=i/im.W;
      if(x>0)st.Push(i-1); if(x<im.W-1)st.Push(i+1); if(y>0)st.Push(i-im.W); if(y<im.H-1)st.Push(i+im.W); }
    for (int i=0;i<N;i++) if (bgm[i] && outside[i]) im.A[i]=0;
  }
  // Dark piece -> ivory: ink stays ink, body greys become light ivory with their shading kept.
  public static void ToIvory(Img im) {
    for (int i=0;i<im.W*im.H;i++) { float l=0.3f*im.R[i]+0.59f*im.G[i]+0.11f*im.B[i];
      float v;
      if (l < 0.06f) v = l;
      else if (l < 0.11f) { float t=(l-0.06f)/0.05f; v = l + t*(0.62f - l); }
      else v = Math.Min(1f, 0.62f + (l-0.11f)*1.15f);
      im.R[i]=Math.Min(1f, v*1.0f); im.G[i]=Math.Min(1f, v*1.005f); im.B[i]=Math.Min(1f, v*1.02f); }
  }
  // Lift a dark piece's body greys a little so it matches the charcoal of the rest of the black set.
  public static void Lift(Img im, float k) {
    for (int i=0;i<im.W*im.H;i++) { float l=0.3f*im.R[i]+0.59f*im.G[i]+0.11f*im.B[i]; if (l < 0.07f) continue;
      float f = Math.Min(k, 1f + (k-1f)*Math.Min(1f,(l-0.07f)/0.05f));
      im.R[i]=Math.Min(1f,im.R[i]*f); im.G[i]=Math.Min(1f,im.G[i]*f); im.B[i]=Math.Min(1f,im.B[i]*f); }
  }
  // Luminance quantiles (and the average colour near each) of opaque, non-ink pixels: used to read a set's tone palette.
  public static string Tones(Img im, float inkBelow, float[] qs) {
    var L=new List<float[]>();
    for (int i=0;i<im.W*im.H;i++){ if(im.A[i]<0.9f) continue; float l=0.3f*im.R[i]+0.59f*im.G[i]+0.11f*im.B[i]; if(l<inkBelow) continue; L.Add(new[]{l,im.R[i],im.G[i],im.B[i]}); }
    L.Sort((a,b)=>a[0].CompareTo(b[0])); var sb=new System.Text.StringBuilder();
    foreach (float q in qs){ int k=(int)(q*(L.Count-1)); float r=0,g=0,b=0; int n=0; for(int j=Math.Max(0,k-200);j<=Math.Min(L.Count-1,k+200);j++){r+=L[j][1];g+=L[j][2];b+=L[j][3];n++;}
      sb.AppendFormat("q{0:0.00}=#{1:x2}{2:x2}{3:x2} ", q, (int)(r/n*255),(int)(g/n*255),(int)(b/n*255)); }
    return sb.ToString();
  }
  // Flatten smooth shading into the set's cel tones: ink stays ink, the rest is split into 4 bands by luminance
  // quantiles and painted with the given palette (12 floats = 4 RGB tones, dark to light). Band edges are cleaned with a mode filter.
  public static void Posterize(Img im, float inkBelow, float[] qs, float[] pal, int passes, int voidR) {
    int W=im.W,H=im.H,N=W*H; var lab=new int[N]; var Ls=new List<float>();
    var lum=new float[N];
    for (int i=0;i<N;i++){ lum[i]=0.3f*im.R[i]+0.59f*im.G[i]+0.11f*im.B[i]; if(im.A[i]>0.5f && lum[i]>=inkBelow) Ls.Add(lum[i]); }
    Ls.Sort(); var th=new float[qs.Length]; for(int k=0;k<qs.Length;k++) th[k]=Ls[(int)(qs[k]*(Ls.Count-1))];
    for (int i=0;i<N;i++){ if(im.A[i]<=0.5f){lab[i]=-2;continue;} if(lum[i]<inkBelow){lab[i]=-1;continue;} int b=0; while(b<th.Length && lum[i]>=th[b]) b++; lab[i]=b; }
    if (voidR > 0) { // big, thick dark areas (e.g. the hood's face void) stay solid ink
      var dark=new bool[N]; for(int i=0;i<N;i++) dark[i]=im.A[i]>0.5f && lum[i]<0.11f;
      var thick=Dilate(Erode(dark,W,H,voidR),W,H,voidR+2);
      for(int i=0;i<N;i++) if(thick[i] && lum[i]<0.16f && im.A[i]>0.5f) lab[i]=-1; }
    var cnt=new int[6];
    for (int pass=0; pass<passes; pass++) { var nl=(int[])lab.Clone();
      for (int y=1;y<H-1;y++) for (int x=1;x<W-1;x++){ int i=y*W+x; if(lab[i]<0) continue; Array.Clear(cnt,0,6);
        for(int dy=-2;dy<=2;dy++)for(int dx=-2;dx<=2;dx++){int yy=y+dy,xx=x+dx; if(yy<0||xx<0||yy>=H||xx>=W)continue; int v=lab[yy*W+xx]; if(v>=0)cnt[v]++;}
        int best=lab[i]; for(int k=0;k<4;k++) if(cnt[k]>cnt[best]) best=k; nl[i]=best; }
      lab=nl; }
    for (int i=0;i<N;i++){ int b=lab[i]; if(b<0) continue; im.R[i]=pal[b*3]; im.G[i]=pal[b*3+1]; im.B[i]=pal[b*3+2]; }
    for (int i=0;i<N;i++){ if(lab[i]==-1){ im.R[i]=0.05f; im.G[i]=0.055f; im.B[i]=0.065f; } }
  }
  // Keep the outer outline as ink but soften interior ink lines (and the big dark void) so a busy piece doesn't out-shout the set.
  public static void SoftenInterior(Img im, int outerDist, float lr, float lg, float lb, float vr, float vg, float vb, int voidR, float sr, float sg, float sb) {
    int W=im.W,H=im.H,N=W*H; var lum=new float[N]; var ink=new bool[N]; var ext=new bool[N];
    for (int i=0;i<N;i++){ lum[i]=0.3f*im.R[i]+0.59f*im.G[i]+0.11f*im.B[i]; ink[i]=im.A[i]>0.5f && lum[i]<0.09f; ext[i]=im.A[i]<=0.5f; }
    var near=Dilate(ext,W,H,outerDist);
    var thick = voidR>0 ? Dilate(Erode(ink,W,H,voidR),W,H,voidR+2) : new bool[N];
    for (int i=0;i<N;i++) thick[i] = thick[i] && ink[i];
    // the largest thick dark area is the face void; other thick dark areas are just shadows
    var comp=new int[N]; int nc=0, bestC=0, bestN=0; var st=new Stack<int>();
    for (int s0=0;s0<N;s0++){ if(!thick[s0]||comp[s0]!=0) continue; nc++; int n=0; st.Push(s0); comp[s0]=nc;
      while(st.Count>0){ int q=st.Pop(); n++; int x=q%W,y=q/W;
        foreach(int j in new[]{x>0?q-1:-1, x<W-1?q+1:-1, y>0?q-W:-1, y<H-1?q+W:-1}) if(j>=0&&thick[j]&&comp[j]==0){comp[j]=nc;st.Push(j);} }
      if(n>bestN){bestN=n;bestC=nc;} }
    for (int i=0;i<N;i++){ if(!ink[i] || near[i]) continue;
      if (thick[i] && comp[i]==bestC) { im.R[i]=vr; im.G[i]=vg; im.B[i]=vb; }
      else if (thick[i]) { im.R[i]=sr; im.G[i]=sg; im.B[i]=sb; }
      else { im.R[i]=lr; im.G[i]=lg; im.B[i]=lb; } }
  }
  // Box-blur the colour of opaque pixels (separable, several passes) to wipe out fine texture before flattening.
  public static void BlurColor(Img im, int r, int passes) {
    int W=im.W,H=im.H,N=W*H;
    for (int pass=0;pass<passes;pass++) foreach (bool horiz in new[]{true,false}) {
      var R=new float[N]; var G=new float[N]; var B=new float[N];
      for (int y=0;y<H;y++) for (int x=0;x<W;x++){ int i=y*W+x; if(im.A[i]<=0.5f){R[i]=im.R[i];G[i]=im.G[i];B[i]=im.B[i];continue;}
        float sr=0,sg=0,sb=0; int c=0;
        for (int d=-r; d<=r; d++){ int xx=horiz?x+d:x, yy=horiz?y:y+d; if(xx<0||yy<0||xx>=W||yy>=H) continue; int j=yy*W+xx; if(im.A[j]<=0.5f) continue; sr+=im.R[j]; sg+=im.G[j]; sb+=im.B[j]; c++; }
        R[i]=sr/c; G[i]=sg/c; B[i]=sb/c; }
      im.R=R; im.G=G; im.B=B; }
  }
  // White -> charcoal, keeping the light/dark order so details survive.
  public static void ToCharcoal(Img im) {
    for (int i=0;i<im.W*im.H;i++) { float l=0.3f*im.R[i]+0.59f*im.G[i]+0.11f*im.B[i];
      float v = l < 0.1f ? l*0.4f : 0.04f + (l-0.1f)/0.9f*0.29f;
      im.R[i]=v*0.95f; im.G[i]=v*0.98f; im.B[i]=Math.Min(1f, v*1.06f); }
  }
  public static int[] BBox(Img im) {
    var rows=new int[im.H]; var cols=new int[im.W];
    for (int y=0;y<im.H;y++) for (int x=0;x<im.W;x++) if (im.A[y*im.W+x]>0.24f){rows[y]++;cols[x]++;}
    int T=5, y0=0,y1=im.H-1,x0=0,x1=im.W-1;
    while(rows[y0]<T)y0++; while(rows[y1]<T)y1--; while(cols[x0]<T)x0++; while(cols[x1]<T)x1--;
    return new[]{x0,y0,x1,y1};
  }
  // Pedestal width: widest solid run across the bottom 15% of the piece (drips are narrow, so they don't count).
  public static float BaseWidth(Img im, int[] b) {
    int h=b[3]-b[1]+1; int y0=b[3]-(int)(h*0.15); int best=0;
    for (int y=y0;y<=b[3];y++){ int run=0; for(int x=b[0];x<=b[2];x++){ if(im.A[y*im.W+x]>0.6f){ run++; if(run>best)best=run; } else run=0; } }
    return best;
  }
  public static Img Place(Img src, int[] b, int OUT, float scale) {
    int w=b[2]-b[0]+1, h=b[3]-b[1]+1;
    using (var sb = src.ToBitmap()) using (var o = new Bitmap(OUT,OUT,PixelFormat.Format32bppArgb)) {
      using (var g = Graphics.FromImage(o)) {
        g.InterpolationMode=InterpolationMode.HighQualityBicubic; g.PixelOffsetMode=PixelOffsetMode.HighQuality; g.CompositingQuality=CompositingQuality.HighQuality;
        float dw=w*scale, dh=h*scale;
        var ia = new ImageAttributes(); ia.SetWrapMode(WrapMode.TileFlipXY);
        g.DrawImage(sb, new Rectangle((int)Math.Round((OUT-dw)/2),(int)Math.Round(OUT-6-dh),(int)Math.Round(dw),(int)Math.Round(dh)), b[0],b[1],w,h, GraphicsUnit.Pixel, ia);
      }
      var tmp = System.IO.Path.GetTempFileName(); o.Save(tmp, ImageFormat.Png); var r = Img.Load(tmp); System.IO.File.Delete(tmp); return r;
    }
  }
  // Fill punched-out line work with ink, add an outer outline, sharpen.
  public static void Finish(Img im, float ir, float ig, float ib, int close, int outline, float sharpen) {
    int W=im.W,H=im.H,N=W*H;
    var m=new bool[N]; for(int i=0;i<N;i++) m[i]=im.A[i]>0.35f;
    // drop specks
    var lab=new int[N]; var st=new Stack<int>(); var keep=new bool[N];
    for (int s=0;s<N;s++){ if(!m[s]||lab[s]!=0)continue; var mem=new List<int>(); st.Push(s); lab[s]=1;
      while(st.Count>0){int q=st.Pop(); mem.Add(q); int x=q%W,y=q/W;
        foreach(int j in new[]{x>0?q-1:-1, x<W-1?q+1:-1, y>0?q-W:-1, y<H-1?q+W:-1}) if(j>=0&&m[j]&&lab[j]==0){lab[j]=1;st.Push(j);} }
      if (mem.Count>=200) foreach(int q in mem) keep[q]=true; }
    for (int i=0;i<N;i++) if(!keep[i]) { m[i]=false; if (im.A[i]>0.35f) im.A[i]=0; }
    for (int i=0;i<N;i++) if (im.A[i]<=0.35f && !NearKeep(keep,W,H,i,2)) im.A[i]=0;
    var closed = Erode(Dilate(m,W,H,close),W,H,close);
    // exterior = flood from border through non-closed pixels
    var ext=new bool[N];
    for (int x=0;x<W;x++){st.Push(x);st.Push((H-1)*W+x);} for(int y=0;y<H;y++){st.Push(y*W);st.Push(y*W+W-1);}
    while(st.Count>0){int i=st.Pop(); if(ext[i]||closed[i])continue; ext[i]=true; int x=i%W,y=i/W;
      if(x>0)st.Push(i-1); if(x<W-1)st.Push(i+1); if(y>0)st.Push(i-W); if(y<H-1)st.Push(i+W);}
    // soft outer outline: grey dilation of alpha
    var oa=new float[N];
    for (int y=0;y<H;y++) for (int x=0;x<W;x++){ float best=0;
      for(int dy=-outline;dy<=outline;dy++){int yy=y+dy; if(yy<0||yy>=H)continue;
        for(int dx=-outline;dx<=outline;dx++){int xx=x+dx; if(xx<0||xx>=W)continue; if(dx*dx+dy*dy>outline*outline+outline)continue;
          float v=im.A[yy*W+xx]; if(v>best)best=v;}}
      oa[y*W+x]=best; }
    // smooth the outline edge: two box blurs then a soft threshold
    for (int pass=0; pass<2; pass++) { var t=new float[N];
      for (int y=0;y<H;y++) for (int x=0;x<W;x++){ float sum=0; int c=0;
        for(int dy=-1;dy<=1;dy++)for(int dx=-1;dx<=1;dx++){int xx=x+dx,yy=y+dy; if(xx<0||yy<0||xx>=W||yy>=H)continue; sum+=oa[yy*W+xx]; c++;}
        t[y*W+x]=sum/c; }
      oa=t; }
    for (int i=0;i<N;i++){ float t=Math.Max(0,Math.Min(1,(oa[i]-0.3f)/0.35f)); oa[i]=t*t*(3-2*t); }
    // sharpen colour (unsharp 3x3) on opaque pixels
    var R2=(float[])im.R.Clone(); var G2=(float[])im.G.Clone(); var B2=(float[])im.B.Clone();
    for (int y=1;y<H-1;y++) for (int x=1;x<W-1;x++){ int i=y*W+x; if(im.A[i]<0.5f)continue;
      float r=0,g=0,b=0,c=0; for(int dy=-1;dy<=1;dy++)for(int dx=-1;dx<=1;dx++){int j=i+dy*W+dx; if(im.A[j]<0.5f)continue; r+=im.R[j];g+=im.G[j];b+=im.B[j];c++;}
      r/=c;g/=c;b/=c; R2[i]=im.R[i]+(im.R[i]-r)*sharpen; G2[i]=im.G[i]+(im.G[i]-g)*sharpen; B2[i]=im.B[i]+(im.B[i]-b)*sharpen; }
    for (int i=0;i<N;i++){
      float inkA = (!ext[i]) ? 1f : oa[i];
      float sa=im.A[i]; float a=sa+inkA*(1-sa);
      if (a<=0){ im.A[i]=0; continue; }
      im.R[i]=(Cl(R2[i])*sa+ir*inkA*(1-sa))/a; im.G[i]=(Cl(G2[i])*sa+ig*inkA*(1-sa))/a; im.B[i]=(Cl(B2[i])*sa+ib*inkA*(1-sa))/a; im.A[i]=a; }
  }
  static float Cl(float v){return Math.Max(0,Math.Min(1,v));}
  static bool NearKeep(bool[] k,int W,int H,int i,int r){int x=i%W,y=i/W; for(int dy=-r;dy<=r;dy++)for(int dx=-r;dx<=r;dx++){int xx=x+dx,yy=y+dy; if(xx<0||yy<0||xx>=W||yy>=H)continue; if(k[yy*W+xx])return true;} return false;}
  static bool[] Dilate(bool[] m,int W,int H,int r){ var o=new bool[m.Length];
    for(int y=0;y<H;y++)for(int x=0;x<W;x++){ if(!m[y*W+x])continue;
      for(int dy=-r;dy<=r;dy++){int yy=y+dy; if(yy<0||yy>=H)continue; for(int dx=-r;dx<=r;dx++){int xx=x+dx; if(xx<0||xx>=W)continue; if(dx*dx+dy*dy<=r*r+r)o[yy*W+xx]=true;}}}
    return o; }
  static bool[] Erode(bool[] m,int W,int H,int r){ var inv=new bool[m.Length]; for(int i=0;i<m.Length;i++)inv[i]=!m[i];
    var d=Dilate(inv,W,H,r); for(int i=0;i<m.Length;i++)d[i]=!d[i]; return d; }
}
