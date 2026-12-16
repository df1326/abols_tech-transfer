const dns = require("dns");
dns.setServers(["8.8.8.8", "1.1.1.1"]);

const express = require("express");
const cors = require("cors");
const mongoose = require("mongoose");

const app = express();
const PORT = process.env.PORT || 10000;
const MONGODB_URI = process.env.MONGODB_URI;

app.use(cors());
app.use(express.json({ limit: "10mb" }));

const VALID_STAGES = ["stage1", "stage2", "stage3", "stage4"];

const ReportSchema = new mongoose.Schema(
  {
    id: { type: String, required: true, index: true },
    stage: { type: String, required: true, enum: VALID_STAGES, index: true },
    zone: { type: String, required: true, index: true },
    college: { type: String, default: "" },
    techName: { type: String, default: "" },
    submittedAt: { type: String, default: () => new Date().toISOString() },
    sentToCentral: { type: Boolean, default: true },
    payload: { type: mongoose.Schema.Types.Mixed, required: true }
  },
  { timestamps: true }
);

ReportSchema.index({ stage: 1, id: 1 }, { unique: true });

const ReportModel = mongoose.model("Report", ReportSchema);

async function connectDatabase() {
  if (!MONGODB_URI) {
    console.error("Missing MONGODB_URI environment variable.");
    process.exit(1);
  }
  await mongoose.connect(MONGODB_URI);
  console.log("Connected to MongoDB Atlas.");
}

app.get("/", (req, res) => {
  res.json({
    status: "ok",
    service: "ABOLS Tech Transfer Central API",
    stages: VALID_STAGES
  });
});

app.get("/api/health", (req, res) => {
  res.json({
    ok: true,
    dbState: mongoose.connection.readyState
  });
});

app.get("/api/reports", async (req, res) => {
  try {
    const docs = await ReportModel.find({}).lean();
    const grouped = {
      stage1: [],
      stage2: [],
      stage3: [],
      stage4: []
    };

    for (const doc of docs) {
      if (!VALID_STAGES.includes(doc.stage)) continue;
      const item = {
        ...(doc.payload || {}),
        id: doc.id,
        zone: doc.zone,
        college: doc.college,
        techName: doc.techName,
        submittedAt: doc.submittedAt,
        sentToCentral: doc.sentToCentral !== undefined ? doc.sentToCentral : true
      };
      grouped[doc.stage].push(item);
    }

    res.json(grouped);
  } catch (err) {
    console.error("GET /api/reports error:", err);
    res.status(500).json({ error: "Failed to fetch reports" });
  }
});

app.post("/api/reports/:stage", async (req, res) => {
  try {
    const { stage } = req.params;
    if (!VALID_STAGES.includes(stage)) {
      return res.status(400).json({ error: "Invalid stage" });
    }

    const body = req.body || {};
    const recordId = String(body.id || `${stage.toUpperCase()}-${Date.now()}`).trim();
    const zone = String(body.zone || "").trim();

    if (!zone) {
      return res.status(400).json({ error: "Zone is required" });
    }

    const normalizedPayload = {
      ...body,
      id: recordId,
      zone,
      sentToCentral: true,
      submittedAt: body.submittedAt || new Date().toISOString()
    };

    await ReportModel.findOneAndUpdate(
      { stage, id: recordId },
      {
        $set: {
          id: recordId,
          stage,
          zone,
          college: String(body.college || "").trim(),
          techName: String(body.techName || "").trim(),
          submittedAt: normalizedPayload.submittedAt,
          sentToCentral: true,
          payload: normalizedPayload
        }
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );

    res.status(201).json({ ok: true, id: recordId, stage, record: normalizedPayload });
  } catch (err) {
    console.error("POST /api/reports/:stage error:", err);
    res.status(500).json({ error: "Failed to save report" });
  }
});

app.delete("/api/reports/:stage/:id", async (req, res) => {
  try {
    const { stage, id } = req.params;
    if (!VALID_STAGES.includes(stage)) {
      return res.status(400).json({ error: "Invalid stage" });
    }
    await ReportModel.deleteOne({ stage, id });
    res.json({ ok: true });
  } catch (err) {
    console.error("DELETE /api/reports/:stage/:id error:", err);
    res.status(500).json({ error: "Failed to delete report" });
  }
});

connectDatabase()
  .then(() => {
    app.listen(PORT, () => {
      console.log(`Server listening on port ${PORT}`);
    });
  })
  .catch((err) => {
    console.error("Database connection error:", err);
    process.exit(1);
  });
