const express = require('express');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;

// Serve static files from project root (identical to GitHub Pages)
app.use(express.static(path.join(__dirname)));

app.listen(PORT, () => {
  console.log(`PulseCall static server running at http://localhost:${PORT}`);
});
