param(
    [Parameter(Mandatory = $true)][string]$ImagePath,
    [string]$Language = 'zh-Hans-CN',
    [string]$OutFile
)

# Windows built-in OCR (Windows.Media.Ocr) helper.
# Prints UTF-8 JSON with recognized lines, word tokens and bounding boxes.
# Kept ASCII-only: Windows PowerShell 5.1 reads .ps1 files with the ANSI code page.

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Runtime.WindowsRuntime

$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
})[0]

function Await($op, $type) {
    $method = $asTaskGeneric.MakeGenericMethod($type)
    $task = $method.Invoke($null, @($op))
    try {
        $task.Wait(-1) | Out-Null
    } catch {
        $inner = $_.Exception
        while ($inner.InnerException) { $inner = $inner.InnerException }
        throw ("OCR async failed: " + $inner.GetType().FullName + " :: " + $inner.Message)
    }
    $task.Result
}

$null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Foundation, ContentType = WindowsRuntime]
$null = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]
$null = [Windows.Globalization.Language, Windows.Foundation, ContentType = WindowsRuntime]

$fileStream = [System.IO.File]::OpenRead($ImagePath)
try {
    $randomAccess = [System.IO.WindowsRuntimeStreamExtensions]::AsRandomAccessStream($fileStream)
    $decoder = Await ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($randomAccess)) ([Windows.Graphics.Imaging.BitmapDecoder])
    $bitmap = Await ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])

    $engine = $null
    try { $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage([Windows.Globalization.Language]::new($Language)) } catch { }
    if ($null -eq $engine) { $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages() }
    if ($null -eq $engine) { throw "No OCR engine is available for language $Language" }

    $result = Await ($engine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])

    $lines = @()
    foreach ($line in $result.Lines) {
        $words = @()
        foreach ($word in $line.Words) { $words += $word.Text }
        $firstWord = $line.Words | Select-Object -First 1
        $rect = $firstWord.BoundingRect
        $lines += [pscustomobject]@{
            text  = ($words -join '')
            words = $words
            x     = [math]::Round([double]$rect.X, 1)
            y     = [math]::Round([double]$rect.Y, 1)
            w     = [math]::Round([double]$rect.Width, 1)
            h     = [math]::Round([double]$rect.Height, 1)
        }
    }

    $payload = [pscustomobject]@{
        image        = $ImagePath
        width        = $decoder.PixelWidth
        height       = $decoder.PixelHeight
        recognizer   = $engine.RecognizerLanguage.LanguageTag
        lines        = $lines
    } | ConvertTo-Json -Depth 5 -Compress
} finally {
    $fileStream.Close()
}

if ($OutFile) {
    [System.IO.File]::WriteAllText($OutFile, $payload, (New-Object System.Text.UTF8Encoding($false)))
} else {
    [Console]::OutputEncoding = [System.Text.Encoding]::UTF8
    $payload
}
