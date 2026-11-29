import { useState, useRef, useEffect } from "react"
import { useRouter } from "next/navigation"
import { toast } from "react-hot-toast"
import { errorText } from "@/libs/errorText"

function showBackupError(message: string) {
  toast.error(message, {
    duration: 12000,
    style: {
      maxWidth: "min(36rem, calc(100vw - 2rem))",
      whiteSpace: "pre-wrap",
      overflowWrap: "anywhere",
      textAlign: "left",
    },
  })
}
import { exportTables, exportFiles, importTables, importFiles, TablesImportResult, FilesImportResult } from "./BackupSDK"
import { downloadBlob } from "./downloadBlob"

type TablesExportPhase = "idle" | "exporting" | "done" | "error"
type TablesImportPhase = "idle" | "importing" | "done" | "error"
type FilesExportPhase = "idle" | "exporting" | "done" | "error"
type FilesImportPhase = "idle" | "importing" | "done" | "error"

// How long with no progress update before the UI shows "taking longer than usual".
const STALL_THRESHOLD_MS = 10_000

export function useDbBackup() {
  const router = useRouter()
  // Tables export state
  const [tablesExportPhase, setTablesExportPhase] = useState<TablesExportPhase>("idle")
  const [tablesExportDone, setTablesExportDone] = useState(0)
  const [tablesExportTotal, setTablesExportTotal] = useState(0)
  const [tablesExportError, setTablesExportError] = useState<string | null>(null)

  // Tables import state
  const [tablesImportPhase, setTablesImportPhase] = useState<TablesImportPhase>("idle")
  const [tablesImportDone, setTablesImportDone] = useState(0)
  const [tablesImportTotal, setTablesImportTotal] = useState(0)
  const [tablesImportLabel, setTablesImportLabel] = useState("")
  const [tablesImportResult, setTablesImportResult] = useState<TablesImportResult | null>(null)
  const [tablesImportError, setTablesImportError] = useState<string | null>(null)

  // Files export state
  const [filesExportPhase, setFilesExportPhase] = useState<FilesExportPhase>("idle")
  const [filesExportDone, setFilesExportDone] = useState(0)
  const [filesExportTotal, setFilesExportTotal] = useState(0)
  const [filesExportError, setFilesExportError] = useState<string | null>(null)
  const [includeImagesFiles, setIncludeImagesFiles] = useState(true)

  // Files import state
  const [filesImportPhase, setFilesImportPhase] = useState<FilesImportPhase>("idle")
  const [filesImportDone, setFilesImportDone] = useState(0)
  const [filesImportTotal, setFilesImportTotal] = useState(0)
  const [filesImportLabel, setFilesImportLabel] = useState("")
  const [filesImportResult, setFilesImportResult] = useState<FilesImportResult | null>(null)
  const [filesImportError, setFilesImportError] = useState<string | null>(null)

  // "Taking longer than usual" watchdog: bump lastProgressRef on every progress event; a 1s ticker
  // flips isStalled on once nothing has advanced for STALL_THRESHOLD_MS, and back off on the next
  // progress event. Marks stall detection so a genuinely stuck operation is distinguishable from a
  // slow-but-alive one.
  const [isStalled, setIsStalled] = useState(false)
  // stamped when an operation starts, not at mount - reading Date.now() during render also made a
  // page that sat idle before the first click report "stalled" on the ticker's very first tick
  const lastProgressRef = useRef(0)
  const bumpProgress = () => {
    lastProgressRef.current = Date.now()
    setIsStalled(false)
  }

  const isBusy =
    tablesExportPhase === "exporting" ||
    tablesImportPhase === "importing" ||
    filesExportPhase === "exporting" ||
    filesImportPhase === "importing"

  useEffect(() => {
    if (!isBusy) return
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault()
    }
    window.addEventListener("beforeunload", handler)
    return () => window.removeEventListener("beforeunload", handler)
  }, [isBusy])

  const [prevIsBusy, setPrevIsBusy] = useState(isBusy)
  if (isBusy !== prevIsBusy) {
    setPrevIsBusy(isBusy)
    if (!isBusy) setIsStalled(false)
  }

  useEffect(() => {
    if (!isBusy) return
    lastProgressRef.current = Date.now()
    const timer = setInterval(() => {
      setIsStalled(Date.now() - lastProgressRef.current > STALL_THRESHOLD_MS)
    }, 1000)
    return () => clearInterval(timer)
  }, [isBusy])

  async function startExportTables() {
    setTablesExportPhase("exporting")
    setTablesExportDone(0)
    setTablesExportTotal(0)
    setTablesExportError(null)
    bumpProgress()

    try {
      const { fileName, blob } = await exportTables((done, total) => {
        bumpProgress()
        setTablesExportDone(done)
        setTablesExportTotal(total)
      })
      downloadBlob(blob, fileName)
      toast.success("Tables backup downloaded!")
      setTablesExportPhase("done")
    } catch (err: unknown) {
      setTablesExportPhase("error")
      const message = errorText(err)
      setTablesExportError(message)
      showBackupError(message)
    }
  }

  async function startExportFiles() {
    setFilesExportPhase("exporting")
    setFilesExportDone(0)
    setFilesExportTotal(0)
    setFilesExportError(null)
    bumpProgress()

    try {
      const { fileName, blob } = await exportFiles(includeImagesFiles, (done, total) => {
        bumpProgress()
        setFilesExportDone(done)
        setFilesExportTotal(total)
      })
      downloadBlob(blob, fileName)
      toast.success("Files backup downloaded!")
      setFilesExportPhase("done")
    } catch (err: unknown) {
      setFilesExportPhase("error")
      const message = errorText(err)
      setFilesExportError(message)
      showBackupError(message)
    }
  }

  async function startImportFiles(files: FileList) {
    if (!files.length) return
    setFilesImportPhase("importing")
    setFilesImportDone(0)
    setFilesImportTotal(0)
    setFilesImportLabel("Reading archive…")
    setFilesImportResult(null)
    setFilesImportError(null)
    bumpProgress()

    try {
      const result = await importFiles(files[0], (done, total, label) => {
        bumpProgress()
        setFilesImportDone(done)
        setFilesImportTotal(total)
        setFilesImportLabel(label)
      })
      setFilesImportResult(result)
      setFilesImportPhase("done")
      router.refresh()

      const totalFiles = result.buckets.reduce((sum, bucket) => sum + bucket.files, 0)
      toast.success(`Restored ${totalFiles} files.`)
    } catch (err: unknown) {
      setFilesImportPhase("error")
      const message = errorText(err)
      setFilesImportError(message)
      showBackupError(message)
    }
  }

  async function startImportTables(files: FileList) {
    if (!files.length) return
    setTablesImportPhase("importing")
    setTablesImportDone(0)
    setTablesImportTotal(0)
    setTablesImportLabel("Reading files…")
    setTablesImportResult(null)
    setTablesImportError(null)
    bumpProgress()

    try {
      const result = await importTables(Array.from(files), (done, total, label) => {
        bumpProgress()
        setTablesImportDone(done)
        setTablesImportTotal(total)
        setTablesImportLabel(label)
      })
      setTablesImportResult(result)
      setTablesImportPhase("done")
      router.refresh()

      const totalRows = result.tables.reduce((sum, table) => sum + table.rows, 0)
      toast.success(`Restored ${totalRows} rows across ${result.tables.length} tables.`)
    } catch (err: unknown) {
      setTablesImportPhase("error")
      const message = errorText(err)
      setTablesImportError(message)
      showBackupError(message)
    }
  }

  function reset() {
    setTablesExportPhase("idle")
    setTablesExportDone(0)
    setTablesExportTotal(0)
    setTablesExportError(null)
    setTablesImportPhase("idle")
    setTablesImportDone(0)
    setTablesImportTotal(0)
    setTablesImportLabel("")
    setTablesImportResult(null)
    setTablesImportError(null)
    setFilesExportPhase("idle")
    setFilesExportDone(0)
    setFilesExportTotal(0)
    setFilesExportError(null)
    setFilesImportPhase("idle")
    setFilesImportDone(0)
    setFilesImportTotal(0)
    setFilesImportLabel("")
    setFilesImportResult(null)
    setFilesImportError(null)
  }

  const tablesExportProgress = tablesExportTotal > 0 ? Math.round((tablesExportDone / tablesExportTotal) * 100) : 0
  const tablesImportProgress = tablesImportTotal > 0 ? Math.round((tablesImportDone / tablesImportTotal) * 100) : 0
  const filesExportProgress = filesExportTotal > 0 ? Math.round((filesExportDone / filesExportTotal) * 100) : 0
  const filesImportProgress = filesImportTotal > 0 ? Math.round((filesImportDone / filesImportTotal) * 100) : 0

  // The label of whichever operation is currently running — used by the stall notice so it can say
  // what is still in flight.
  let activeLabel = ""
  if (tablesExportPhase === "exporting") activeLabel = "exporting tables"
  else if (filesExportPhase === "exporting") activeLabel = "exporting files"
  else if (tablesImportPhase === "importing") activeLabel = tablesImportLabel || "importing tables"
  else if (filesImportPhase === "importing") activeLabel = filesImportLabel || "importing files"

  return {
    isBusy, isStalled, activeLabel,
    tablesExportPhase, tablesExportProgress, tablesExportDone, tablesExportTotal, tablesExportError, startExportTables,
    tablesImportPhase, tablesImportProgress, tablesImportDone, tablesImportTotal, tablesImportLabel,
    tablesImportResult, tablesImportError, startImportTables,
    filesExportPhase, filesExportProgress, filesExportDone, filesExportTotal, filesExportError,
    includeImagesFiles, setIncludeImagesFiles, startExportFiles,
    filesImportPhase, filesImportProgress, filesImportDone, filesImportTotal, filesImportLabel,
    filesImportResult, filesImportError, startImportFiles,
    reset,
  }
}
