Add-Type -AssemblyName System.Drawing

$size = 64
$bmp = New-Object System.Drawing.Bitmap($size, $size)
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
$g.Clear([System.Drawing.Color]::Transparent)

# Rounded green-indigo badge background
$bgBrush = New-Object System.Drawing.Drawing2D.LinearGradientBrush(
    (New-Object System.Drawing.Point(0, 0)),
    (New-Object System.Drawing.Point($size, $size)),
    [System.Drawing.Color]::FromArgb(255, 16, 185, 129),
    [System.Drawing.Color]::FromArgb(255, 79, 70, 229)
)
$path = New-Object System.Drawing.Drawing2D.GraphicsPath
$r = 14
$path.AddArc(2, 2, $r, $r, 180, 90)
$path.AddArc($size - $r - 2, 2, $r, $r, 270, 90)
$path.AddArc($size - $r - 2, $size - $r - 2, $r, $r, 0, 90)
$path.AddArc(2, $size - $r - 2, $r, $r, 90, 90)
$path.CloseFigure()
$g.FillPath($bgBrush, $path)

# Leafy greens
$leafBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 134, 239, 172))
$g.FillEllipse($leafBrush, 16, 10, 18, 14)
$g.FillEllipse($leafBrush, 30, 8, 18, 14)

# Carrot
$carrotBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 251, 146, 60))
$carrotPts = @(
    (New-Object System.Drawing.Point(36, 16)),
    (New-Object System.Drawing.Point(48, 32)),
    (New-Object System.Drawing.Point(32, 34))
)
$g.FillPolygon($carrotBrush, $carrotPts)

# Tomato
$tomatoBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 239, 68, 68))
$g.FillEllipse($tomatoBrush, 15, 19, 20, 20)

# Basket
$basketBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 254, 243, 199))
$basketPts = @(
    (New-Object System.Drawing.Point(12, 34)),
    (New-Object System.Drawing.Point(52, 34)),
    (New-Object System.Drawing.Point(46, 54)),
    (New-Object System.Drawing.Point(18, 54))
)
$g.FillPolygon($basketBrush, $basketPts)
$rimPen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(255, 180, 83, 9), 3)
$g.DrawLine($rimPen, 10, 34, 54, 34)
$g.DrawPolygon($rimPen, $basketPts)

$g.Dispose()

# Save as valid PNG-encoded .ico file
$msPng = New-Object System.IO.MemoryStream
$bmp.Save($msPng, [System.Drawing.Imaging.ImageFormat]::Png)
$pngBytes = $msPng.ToArray()
$msPng.Dispose()
$bmp.Dispose()

$icoPath = Join-Path (Split-Path -Parent $MyInvocation.MyCommand.Path) "app.ico"
$fs = [System.IO.File]::Create($icoPath)
$bw = New-Object System.IO.BinaryWriter($fs)
# ICONDIR: Reserved(2)=0, Type(2)=1, Count(2)=1
$bw.Write([uint16]0)
$bw.Write([uint16]1)
$bw.Write([uint16]1)
# ICONDIRENTRY: Width, Height, ColorCount, Reserved, Planes, BitCount, BytesInRes, ImageOffset
$bw.Write([byte]64)
$bw.Write([byte]64)
$bw.Write([byte]0)
$bw.Write([byte]0)
$bw.Write([uint16]1)
$bw.Write([uint16]32)
$bw.Write([uint32]$pngBytes.Length)
$bw.Write([uint32]22)
$bw.Write($pngBytes)
$bw.Close()
$fs.Close()
Write-Host "Created $icoPath ($($pngBytes.Length) bytes PNG)"
