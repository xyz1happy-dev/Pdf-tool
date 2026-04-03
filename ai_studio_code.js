const express = require('express');
const multer = require('multer');
const { PDFDocument, rgb } = require('pdf-lib');
const pdfParse = require('pdf-parse');
const sharp = require('sharp');
const fetch = require('node-fetch');
const path = require('path');
const fs = require('fs');

const app = express();
const upload = multer({ dest: 'uploads/', limits: { fileSize: 10 * 1024 * 1024 } });

// CONFIGURATION
const PORT = process.env.PORT || 3000;
const HUGGINGFACE_API_KEY = "your_api_key_here"; // Replace with your key

app.use(express.json());
app.use(express.static('public'));

// --- PDF TOOLS ---

// Merge PDFs
app.post('/api/pdf/merge', upload.array('files'), async (req, res) => {
    try {
        const mergedPdf = await PDFDocument.create();
        for (const file of req.files) {
            const pdfBytes = fs.readFileSync(file.path);
            const pdf = await PDFDocument.load(pdfBytes);
            const copiedPages = await mergedPdf.copyPages(pdf, pdf.getPageIndices());
            copiedPages.forEach((page) => mergedPdf.addPage(page));
        }
        const pdfBytes = await mergedPdf.save();
        res.contentType("application/pdf");
        res.send(Buffer.from(pdfBytes));
    } catch (err) {
        res.status(500).json({ error: err.message });
    } finally {
        req.files.forEach(f => fs.unlinkSync(f.path));
    }
});

// Extract Text for AI
app.post('/api/pdf/extract-text', upload.single('file'), async (req, res) => {
    try {
        const dataBuffer = fs.readFileSync(req.file.path);
        const data = await pdfParse(dataBuffer);
        res.json({ text: data.text });
    } catch (err) {
        res.status(500).json({ error: err.message });
    } finally {
        if (req.file) fs.unlinkSync(req.file.path);
    }
});

// --- AI TOOLS (Hugging Face) ---

async function queryHF(model, payload) {
    const response = await fetch(`https://api-inference.huggingface.co/models/${model}`, {
        headers: { Authorization: `Bearer ${HUGGINGFACE_API_KEY}` },
        method: "POST",
        body: JSON.stringify(payload),
    });
    return await response.json();
}

app.post('/api/ai/summarize', async (req, res) => {
    try {
        const { text } = req.body;
        const result = await queryHF("facebook/bart-large-cnn", { inputs: text.substring(0, 3000) });
        res.json(result[0]);
    } catch (err) {
        res.status(500).json({ error: "AI Processing Failed" });
    }
});

app.post('/api/ai/chat', async (req, res) => {
    try {
        const { text, question } = req.body;
        const prompt = `Context: ${text.substring(0, 2000)}\n\nQuestion: ${question}\nAnswer:`;
        const result = await queryHF("mistralai/Mistral-7B-Instruct-v0.2", { inputs: prompt });
        res.json(result);
    } catch (err) {
        res.status(500).json({ error: "AI Chat Failed" });
    }
});

// --- IMAGE TOOLS ---

app.post('/api/image/process', upload.single('image'), async (req, res) => {
    try {
        const { action, format } = req.body;
        let pipeline = sharp(req.file.path);

        if (action === 'compress') pipeline = pipeline.jpeg({ quality: 60 });
        if (format) pipeline = pipeline.toFormat(format);

        const buffer = await pipeline.toBuffer();
        res.contentType(`image/${format || 'jpeg'}`);
        res.send(buffer);
    } catch (err) {
        res.status(500).json({ error: err.message });
    } finally {
        if (req.file) fs.unlinkSync(req.file.path);
    }
});

app.listen(PORT, () => console.log(`Server running on http://localhost:${PORT}`));