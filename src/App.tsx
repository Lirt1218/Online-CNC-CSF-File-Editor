import React, { useState, useMemo, useRef, useEffect } from "react";
import {
  Upload, Download, Search, Plus, Trash2, Undo2, Redo2, FileText,
  Globe, X, ChevronLeft, ChevronRight, Info, Copy
} from "lucide-react";
import { 
  parseCsf,
  parseCsfJson,
  labelHasExtraValue,
  compileCsf, 
  LANGUAGE_LIST, 
  LANGUAGES,
  CsfFile, 
  CsfLabel 
} from "./utils/csf";

// Standard Red Alert 2 & Yuri's Revenge sample strings for instant preview
const SAMPLE_CSF_LABELS: CsfLabel[] = [
  { id: "s1", name: "GUI:Loading", value: "Loading...", extraValue: "" },
  { id: "s2", name: "TXT:PLAY", value: "Play Game", extraValue: "" },
  { id: "s3", name: "Name:E1", value: "GI", extraValue: "" },
  { id: "s4", name: "Description:E1", value: "Standard Allied defensive infantry. Armed with a machine gun, they can deploy sandbags for extra protection and firepower.", extraValue: "" },
  { id: "s5", name: "Name:E2", value: "Conscript", extraValue: "" },
  { id: "s6", name: "Description:E2", value: "Cheap and highly loyal Soviet infantry armed with a submachine gun. Excellent in large numbers.", extraValue: "" },
  { id: "s7", name: "Name:APOC", value: "Apocalypse Tank", extraValue: "" },
  { id: "s8", name: "Description:APOC", value: "Soviet heavy assault tank. Armed with dual 120mm cannons and Mammoth anti-aircraft missile pods. Self-repairs.", extraValue: "" },
  { id: "s9", name: "Name:YURI", value: "Yuri Clone", extraValue: "" },
  { id: "s10", name: "Description:YURI", value: "Tactical psychic unit. Capable of telepathically controlling almost any enemy ground unit or vehicle.", extraValue: "" },
  { id: "s11", name: "Name:CHRONO", value: "Chrono Legionnaire", extraValue: "" },
  { id: "s12", name: "Description:CHRONO", value: "Special Allied assault trooper. Warps across the battlefield and phased-out targets from the space-time continuum.", extraValue: "" },
  { id: "s13", name: "STT:PowerLow", value: "Power Low! Radar, base defenses, and factory production speeds are severely disabled.", extraValue: "" },
  { id: "s14", name: "TXT:VICTORY", value: "VICTORY", extraValue: "" },
  { id: "s15", name: "TXT:DEFEAT", value: "DEFEAT", extraValue: "" },
  { id: "s16", name: "Name:SHK", value: "Tesla Trooper", extraValue: "" },
  { id: "s17", name: "Description:SHK", value: "Heavy armored Soviet infantry immune to running over. Discharges deadly electric bolts that can power up Tesla Coils.", extraValue: "Yuri's Revenge Expansion" },
  { id: "s18", name: "GUI:MainMenu", value: "Main Menu", extraValue: "" },
  { id: "s19", name: "TXT:OK", value: "OK", extraValue: "" },
  { id: "s20", name: "TXT:CANCEL", value: "Cancel", extraValue: "" }
];

export default function App() {
  const [csfFile, setCsfFile] = useState<CsfFile | null>(null);
  const [fileName, setFileName] = useState<string>("");
  const [selectedLabelId, setSelectedLabelId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [searchIn, setSearchIn] = useState<"both" | "name" | "value">("both");
  const [filterHasExtra, setFilterHasExtra] = useState<boolean>(false);
  const [filterModifiedOnly, setFilterModifiedOnly] = useState<boolean>(false);
  const [viewMode, setViewMode] = useState<"categorized" | "flat">("categorized");
  const [expandedCategories, setExpandedCategories] = useState<Record<string, boolean>>({});
  
  // Pagination State
  const [currentPage, setCurrentPage] = useState<number>(1);
  const pageSize = 30; // Highly efficient render budget

  // Modification logs
  const [baseline, setBaseline] = useState<CsfFile | null>(null);
  const [newLabelCounter, setNewLabelCounter] = useState<number>(1);

  // Undo / Redo history stack
  const [history, setHistory] = useState<CsfFile[]>([]);
  const [historyIndex, setHistoryIndex] = useState<number>(-1);

  // Calculate changes from the original document, not the bounded undo stack.
  const modifiedIds = useMemo(() => {
    const original = new Map<string, CsfLabel>((baseline?.labels ?? []).map(label => [label.id, label] as const));
    return new Set((csfFile?.labels ?? []).filter(label => {
      const old = original.get(label.id);
      return !old || old.name !== label.name || old.value !== label.value ||
        (old.extraValue ?? "") !== (label.extraValue ?? "") ||
        (old.hasString !== false) !== (label.hasString !== false) ||
        labelHasExtraValue(old) !== labelHasExtraValue(label);
    }).map(label => label.id));
  }, [baseline, csfFile]);

  // Success / Error alerts
  const [notification, setNotification] = useState<{ type: "success" | "error" | "info"; text: string } | null>(null);

  // Custom confirmation modal state
  const [confirmDialog, setConfirmDialog] = useState<{
    isOpen: boolean;
    title: string;
    message: string;
    onConfirm: () => void;
  }>({
    isOpen: false,
    title: "",
    message: "",
    onConfirm: () => {},
  });

  const showConfirm = (title: string, message: string, onConfirm: () => void) => {
    setConfirmDialog({
      isOpen: true,
      title,
      message,
      onConfirm: () => {
        onConfirm();
        setConfirmDialog(prev => ({ ...prev, isOpen: false }));
      }
    });
  };

  // Language for the UI itself (English / Chinese)
  const [uiLang, setUiLang] = useState<"zh" | "en">((): "zh" | "en" => {
    try {
      const saved = localStorage.getItem("csf_editor_ui_lang");
      if (saved === "zh" || saved === "en") return saved;
    } catch (e) {}
    return "zh"; // Default to Chinese
  });

  const toggleUiLang = () => {
    const next = uiLang === "zh" ? "en" : "zh";
    setUiLang(next);
    try {
      localStorage.setItem("csf_editor_ui_lang", next);
    } catch (e) {}
    triggerNotification("info", next === "zh" ? "界面语言已切换为中文" : "UI language switched to English");
  };

  const t = (en: string, zh: string) => {
    return uiLang === "zh" ? zh : en;
  };

  // References
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Trigger brief notification banner
  const triggerNotification = (type: "success" | "error" | "info", text: string) => {
    setNotification({ type, text });
    setTimeout(() => {
      setNotification(prev => prev?.text === text ? null : prev);
    }, 4000);
  };

  // Set initial state from loaded labels
  const loadFileState = (file: CsfFile, name: string) => {
    setCsfFile(file);
    setFileName(name);
    setSelectedLabelId(file.labels.length > 0 ? file.labels[0].id : null);
    setBaseline(file);
    setNewLabelCounter(1);
    setFilterHasExtra(false);
    setFilterModifiedOnly(false);
    setSearchQuery("");
    setCurrentPage(1);
    setExpandedCategories(file.labels.length > 0 ? { [getLabelCategory(file.labels[0].name)]: true } : {});

    // Reset history stack
    setHistory([file]);
    setHistoryIndex(0);
    triggerNotification("success", t(`Successfully loaded file: ${name} with ${file.labels.length} strings`, `成功载入文件：${name}，共 ${file.labels.length} 条字条`));
  };

  // Load sample Red Alert 2 strings
  const loadSampleData = () => {
    const sampleFile: CsfFile = {
      version: 3,
      language: 0, // US English
      labels: JSON.parse(JSON.stringify(SAMPLE_CSF_LABELS))
    };
    loadFileState(sampleFile, "ra2_sample.csf");
  };

  // Create an empty fresh CSF file
  const createNewFile = () => {
    const emptyFile: CsfFile = {
      version: 3,
      language: 0,
      labels: [
        { id: "new_1", name: "TXT:NEW_LABEL", value: "New Value", extraValue: "" }
      ]
    };
    loadFileState(emptyFile, "unnamed.csf");
  };

  // Binary .csf / .json parser handler
  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const extension = file.name.substring(file.name.lastIndexOf(".")).toLowerCase();
    
    try {
      if (extension === ".csf") {
        const arrayBuffer = await file.arrayBuffer();
        const parsed = parseCsf(arrayBuffer);
        loadFileState(parsed, file.name);
      } else if (extension === ".json") {
        const text = await file.text();
        loadFileState(parseCsfJson(JSON.parse(text)), file.name);
      } else {
        throw new Error(t("Unsupported file format. Please upload a .csf or .json file.", "不支持的文件格式。请上传 .csf 或 .json 文件。"));
      }
    } catch (err: any) {
      console.error(err);
      triggerNotification("error", t(`Parse failed: ${err.message || err}`, `解析失败：${err.message || err}`));
    } finally {
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    }
  };

  // Each snapshot is an immutable document, including header metadata.
  // Labels are replaced rather than mutated, so unchanged labels are shared.
  const commitToHistory = (nextFile: CsfFile) => {
    const nextHistory = [...history.slice(0, historyIndex + 1), nextFile].slice(-50);
    setHistory(nextHistory);
    setHistoryIndex(nextHistory.length - 1);
    setCsfFile(nextFile);
  };

  const restoreHistory = (index: number) => {
    const file = history[index];
    if (!file) return;
    setHistoryIndex(index);
    setCsfFile(file);
    setSelectedLabelId(id => file.labels.some(label => label.id === id) ? id : file.labels[0]?.id ?? null);
  };

  const handleUndo = () => {
    if (historyIndex > 0) {
      restoreHistory(historyIndex - 1);
      triggerNotification("info", t("Undo action applied", "撤销操作已应用"));
    }
  };

  const handleRedo = () => {
    if (historyIndex < history.length - 1) {
      restoreHistory(historyIndex + 1);
      triggerNotification("info", t("Redo action applied", "重做操作已应用"));
    }
  };

  const handleUpdateActiveLabel = (updatedFields: Partial<Omit<CsfLabel, "id">>) => {
    if (!csfFile || !selectedLabelId) return;
    const current = csfFile.labels.find(label => label.id === selectedLabelId);
    if (!current) return;
    const updated = { ...current, ...updatedFields };
    if (updatedFields.value !== undefined || updatedFields.extraValue !== undefined) {
      if (updated.value !== "" || (updated.extraValue ?? "") !== "") updated.hasString = true;
    }
    if (updatedFields.extraValue !== undefined) updated.hasExtraValue = updatedFields.extraValue.length > 0;
    if (JSON.stringify(current) === JSON.stringify(updated)) return;
    commitToHistory({
      ...csfFile,
      labels: csfFile.labels.map(label => label.id === selectedLabelId ? updated : label)
    });
  };

  // Handle language change
  const handleLanguageChange = (langId: number) => {
    if (!csfFile || langId === csfFile.language || !Number.isInteger(langId) || langId < 0 || langId > 0xFFFFFFFF) return;
    const nextFile = { ...csfFile, language: langId };
    commitToHistory(nextFile);
    triggerNotification("success", t(`Language set to ${LANGUAGES[langId] || "Unknown"}`, `语言标识已变更为 ${LANGUAGES[langId] || "未知"}`));
  };

  // Handle version change
  const handleVersionChange = (version: number) => {
    if (!csfFile || version === csfFile.version || !Number.isInteger(version) || version < 0 || version > 0xFFFFFFFF) return;
    const nextFile = { ...csfFile, version };
    commitToHistory(nextFile);
    triggerNotification("success", t(`Version code updated to ${version}`, `版本号已变更为 ${version}`));
  };

  const uniqueName = (base: string) => {
    const names = new Set((csfFile?.labels ?? []).map(label => label.name.toLowerCase()));
    let name = base;
    for (let count = 2; names.has(name.toLowerCase()); count++) name = base + "_" + count;
    return name;
  };

  // Add a brand new string label
  const handleAddLabel = () => {
    if (!csfFile) return;
    
    const count = newLabelCounter;
    setNewLabelCounter(count + 1);

    const newLabel: CsfLabel = {
      id: `new_lbl_${Date.now()}_${count}`,
      name: uniqueName(`TXT:NEW_LABEL_${count}`),
      value: "New translation string description",
      extraValue: ""
    };

    const nextLabels = [newLabel, ...csfFile.labels];

    
    // Select the new label immediately
    setSelectedLabelId(newLabel.id);

    
    // Reset page to 1 so the user can see it instantly
    setCurrentPage(1);
    
    commitToHistory({ ...csfFile, labels: nextLabels });
    triggerNotification("success", t(`Added new label ${newLabel.name}`, `已新增字符串 ${newLabel.name}`));
  };

  // Duplicate the selected label
  const handleDuplicateLabel = (target: CsfLabel) => {
    if (!csfFile) return;

    const count = newLabelCounter;
    setNewLabelCounter(count + 1);

    const dupLabel: CsfLabel = {
      ...target,
      id: `dup_lbl_${Date.now()}_${count}`,
      name: uniqueName(`${target.name}_COPY`)
    };

    const targetIndex = csfFile.labels.findIndex(lbl => lbl.id === target.id);
    const nextLabels = [...csfFile.labels];
    
    // Insert immediately below target
    if (targetIndex !== -1) {
      nextLabels.splice(targetIndex + 1, 0, dupLabel);
    } else {
      nextLabels.unshift(dupLabel);
    }


    setSelectedLabelId(dupLabel.id);
    setExpandedCategories(prev => ({ ...prev, [getLabelCategory(dupLabel.name)]: true }));

    commitToHistory({ ...csfFile, labels: nextLabels });
    triggerNotification("success", t(`Duplicated label as ${dupLabel.name}`, `已克隆复制字条为 ${dupLabel.name}`));
  };

  // Delete specific label
  const handleDeleteLabel = (labelId: string, labelName: string) => {
    if (!csfFile) return;

    const targetIndex = csfFile.labels.findIndex(lbl => lbl.id === labelId);
    const nextLabels = csfFile.labels.filter(lbl => lbl.id !== labelId);
    

    // Auto-select another label nearby if deleted active one
    if (selectedLabelId === labelId) {
      if (nextLabels.length > 0) {
        const nextSelectedIndex = Math.min(targetIndex, nextLabels.length - 1);
        setSelectedLabelId(nextLabels[nextSelectedIndex].id);
      } else {
        setSelectedLabelId(null);
      }
    }


    commitToHistory({ ...csfFile, labels: nextLabels });
    triggerNotification("info", t(`Removed label ${labelName}`, `已移除字条 ${labelName}`));
  };

  // Export as Binary CSF file
  const handleExportCsf = () => {
    if (!csfFile) return;

    try {
      const bytes = compileCsf(csfFile);
      const blob = new Blob([bytes], { type: "application/octet-stream" });
      const url = URL.createObjectURL(blob);
      
      const link = document.createElement("a");
      link.href = url;
      
      // Ensure file name ends with .csf
      let outName = fileName || "ra2_edited.csf";
      if (!outName.toLowerCase().endsWith(".csf")) {
        const dotIdx = outName.lastIndexOf(".");
        if (dotIdx !== -1) {
          outName = outName.substring(0, dotIdx) + ".csf";
        } else {
          outName = outName + ".csf";
        }
      }

      link.download = outName;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      // Allow the browser to begin consuming the Blob before releasing the URL.
      window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
      
      triggerNotification("success", t(`Successfully exported binary CSF file: ${outName}`, `成功编译并导出二进制 CSF 文件：${outName}`));
    } catch (err: any) {
      console.error(err);
      triggerNotification("error", t(`Compilation failed: ${err.message || err}`, `编译导出失败：${err.message || err}`));
    }
  };

  // Export as JSON backup
  const handleExportJson = () => {
    if (!csfFile) return;

    try {
      const dataStr = JSON.stringify(csfFile, null, 2);
      const blob = new Blob([dataStr], { type: "application/json" });
      const url = URL.createObjectURL(blob);

      const link = document.createElement("a");
      link.href = url;
      
      let outName = fileName || "ra2_edited.csf";
      const dotIdx = outName.lastIndexOf(".");
      if (dotIdx !== -1) {
        outName = outName.substring(0, dotIdx) + ".json";
      } else {
        outName = outName + ".json";
      }

      link.download = outName;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      // Allow the browser to begin consuming the Blob before releasing the URL.
      window.setTimeout(() => URL.revokeObjectURL(url), 30_000);

      triggerNotification("success", t(`Successfully exported JSON file: ${outName}`, `成功导出 JSON 备份文件：${outName}`));
    } catch (err: any) {
      console.error(err);
      triggerNotification("error", t(`JSON generation failed: ${err.message || err}`, `JSON 导出失败：${err.message || err}`));
    }
  };

  // Clean loaded states and restart
  const handleReset = () => {
    showConfirm(
      t("Close File", "关闭文件"),
      t(
        "Are you sure you want to close this file? Any unsaved changes will be lost.",
        "您确定要关闭当前文件吗？所有未导出的修改都将丢失。"
      ),
      () => {
        setCsfFile(null);
        setFileName("");
        setSelectedLabelId(null);
        setBaseline(null);
        setHistory([]);
        setHistoryIndex(-1);
        setSearchQuery("");
        setCurrentPage(1);
      }
    );
  };

  // Find currently active label object
  const activeLabel = useMemo(() => {
    if (!csfFile || !selectedLabelId) return null;
    return csfFile.labels.find(lbl => lbl.id === selectedLabelId) || null;
  }, [csfFile, selectedLabelId]);

  // Compute filtered list based on query, search flags, and filters
  const filteredLabels = useMemo(() => {
    if (!csfFile) return [];

    const query = searchQuery.toLowerCase().trim();
    
    return csfFile.labels.filter(label => {
      // 1. Text Search filter
      let textMatch = true;
      if (query.length > 0) {
        const nameMatch = label.name.toLowerCase().includes(query);
        const valMatch = label.value.toLowerCase().includes(query);
        
        if (searchIn === "name") {
          textMatch = nameMatch;
        } else if (searchIn === "value") {
          textMatch = valMatch;
        } else {
          textMatch = nameMatch || valMatch;
        }
      }

      // 2. Extra values filter
      const extraMatch = !filterHasExtra || labelHasExtraValue(label);

      // 3. Modified only filter
      const modifiedMatch = !filterModifiedOnly || modifiedIds.has(label.id);

      return textMatch && extraMatch && modifiedMatch;
    });
  }, [csfFile, searchQuery, searchIn, filterHasExtra, filterModifiedOnly, modifiedIds]);

  // Parse category prefix from string key (e.g. GUI:Name -> GUI, TXT:PLAY -> TXT, theme:intro -> THEME)
  const getLabelCategory = (name: string): string => {
    const colonIdx = name.indexOf(":");
    if (colonIdx !== -1) {
      const prefix = name.substring(0, colonIdx).trim();
      if (prefix && !/^\d+$/.test(prefix)) {
        return prefix.toUpperCase();
      }
    }
    return "OTHER";
  };

  // Group filtered strings by parsed categories
  const labelsByCategory = useMemo(() => {
    const groups: Record<string, CsfLabel[]> = Object.create(null);
    filteredLabels.forEach(lbl => {
      const cat = getLabelCategory(lbl.name);
      if (!groups[cat]) {
        groups[cat] = [];
      }
      groups[cat].push(lbl);
    });
    return groups;
  }, [filteredLabels]);

  useEffect(() => {
    if (!searchQuery.trim()) return;
    setExpandedCategories(Object.fromEntries(Object.keys(labelsByCategory).map(key => [key, true])));
  }, [searchQuery, searchIn]);

  // Sort category keys alphabetically but keep OTHER at bottom
  const sortedCategories = useMemo(() => {
    const categories = Object.keys(labelsByCategory);
    categories.sort((a, b) => {
      if (a === "OTHER") return 1;
      if (b === "OTHER") return -1;
      return a.localeCompare(b);
    });
    return categories;
  }, [labelsByCategory]);

  const handleToggleCategory = (cat: string) => {
    setExpandedCategories(prev => ({
      ...prev,
      [cat]: !prev[cat]
    }));
  };

  const handleExpandAllCategories = () => {
    const next: Record<string, boolean> = {};
    sortedCategories.forEach(cat => {
      next[cat] = true;
    });
    setExpandedCategories(next);
  };

  const handleCollapseAllCategories = () => {
    const next: Record<string, boolean> = {};
    sortedCategories.forEach(cat => {
      next[cat] = false;
    });
    setExpandedCategories(next);
  };

  // Handle auto-reset to page 1 on search filter change
  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, searchIn, filterHasExtra, filterModifiedOnly]);

  // Computed Pagination list
  const totalPages = Math.max(1, Math.ceil(filteredLabels.length / pageSize));
  
  useEffect(() => {
    setCurrentPage(page => Math.min(page, totalPages));
  }, [totalPages]);

  const paginatedLabels = useMemo(() => {
    const startIndex = (currentPage - 1) * pageSize;
    return filteredLabels.slice(startIndex, startIndex + pageSize);
  }, [filteredLabels, currentPage]);

  // Safe page navigation
  const handlePageChange = (newPage: number) => {
    if (newPage >= 1 && newPage <= totalPages) {
      setCurrentPage(newPage);
    }
  };

  // Keyboard controls for walking through strings (ArrowUp/ArrowDown to change active label!)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (csfFile && (e.ctrlKey || e.metaKey) && !e.altKey) {
        const key = e.key.toLowerCase();
        if (key === "z" || key === "y") {
          e.preventDefault();
          if (key === "y" || e.shiftKey) handleRedo();
          else handleUndo();
          return;
        }
      }
      if (!csfFile || filteredLabels.length === 0 || !selectedLabelId) return;

      // Do not navigate with arrows if typing in a text editing area
      const activeEl = document.activeElement;
      if (activeEl && (activeEl.tagName === "INPUT" || activeEl.tagName === "TEXTAREA")) {
        // Exception: allow navigating via Ctrl + ArrowUp/ArrowDown
        if (!e.ctrlKey) return;
      }

      const currentIndex = filteredLabels.findIndex(lbl => lbl.id === selectedLabelId);
      if (currentIndex === -1) return;

      if (e.key === "ArrowDown" || (e.key === "j" && e.ctrlKey)) {
        e.preventDefault();
        const nextIndex = Math.min(currentIndex + 1, filteredLabels.length - 1);
        setSelectedLabelId(filteredLabels[nextIndex].id);
        
        // Auto navigate page if index exceeds visible page scope
        const expectedPage = Math.floor(nextIndex / pageSize) + 1;
        if (expectedPage !== currentPage) {
          setCurrentPage(expectedPage);
        }
      } else if (e.key === "ArrowUp" || (e.key === "k" && e.ctrlKey)) {
        e.preventDefault();
        const prevIndex = Math.max(currentIndex - 1, 0);
        setSelectedLabelId(filteredLabels[prevIndex].id);

        const expectedPage = Math.floor(prevIndex / pageSize) + 1;
        if (expectedPage !== currentPage) {
          setCurrentPage(expectedPage);
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [csfFile, filteredLabels, selectedLabelId, currentPage, history, historyIndex, uiLang]);

  // Highlight matches in the compact navigator without changing the source text.
  const renderHighlightedText = (text: string, query: string) => {
    const needle = query.trim().toLowerCase();
    if (!needle) return text;
    const chunks: React.ReactNode[] = [];
    let from = 0;
    const lower = text.toLowerCase();
    for (let index = lower.indexOf(needle, from); index !== -1; index = lower.indexOf(needle, from)) {
      chunks.push(text.slice(from, index));
      chunks.push(<mark key={index}>{text.slice(index, index + needle.length)}</mark>);
      from = index + needle.length;
    }
    chunks.push(text.slice(from));
    return chunks;
  };

  const sourceIndex = useMemo(() => new Map<string, number>(
    (csfFile?.labels ?? []).map((label, index) => [label.id, index + 1] as const)
  ), [csfFile]);
  const hasDocumentChanges = csfFile !== baseline;
  const removeLabel = (label: CsfLabel) => showConfirm(
    t("Delete Label", "删除字条"),
    t(`Are you sure you want to delete label "${label.name}"?`, `确定要删除字条 "${label.name}" 吗？`),
    () => handleDeleteLabel(label.id, label.name)
  );
  const renderRow = (label: CsfLabel) => (
    <div className={`string-row ${selectedLabelId === label.id ? "selected" : ""}`} key={label.id}>
      <button type="button" className="string-select" onClick={() => setSelectedLabelId(label.id)}
        aria-pressed={selectedLabelId === label.id}>
        <span className="row-number">{String(sourceIndex.get(label.id) ?? "").padStart(3, "0")}</span>
        <span className="row-body">
          <span className="row-key" title={label.name}>{renderHighlightedText(label.name, searchIn !== "value" ? searchQuery : "")}</span>
          <span className="row-value" title={label.value}>{label.value ? renderHighlightedText(label.value, searchIn !== "name" ? searchQuery : "") : t("(empty)", "（空文本）")}</span>
        </span>
        <span className="row-flags">
          {labelHasExtraValue(label) && <span className="flag" title="WRTS">W</span>}
          {modifiedIds.has(label.id) && <span className="modified-dot" title={t("Unsaved edit", "有未保存的修改")} />}
        </span>
      </button>
      <button type="button" className="row-delete" title={t("Delete instantly", "立即删除")}
        aria-label={t(`Delete ${label.name}`, `删除 ${label.name}`)} onClick={() => removeLabel(label)}>
        <Trash2 size={13}/>
      </button>
    </div>
  );

  return (
    <div className="shell">
      <header className="top">
        <div className="brand">
          <div className="brand-mark" aria-hidden="true">CSF</div>
          <div>
            <h1>{t("CSF Editor", "CSF 编辑器")} <span>v1.0</span></h1>
            <small>{t("Command & Conquer · String table workbench", "命令与征服 · 字符串表工作台")}</small>
          </div>
        </div>
        <button className="control language-control" onClick={toggleUiLang}
          title={t("Switch language (English / 中文)", "切换界面语言 (中文 / 英文)")}>
          <Globe size={14} /> <span>{t("中文", "EN")}</span>
        </button>
      </header>
      <input type="file" ref={fileInputRef} onChange={handleFileUpload} accept=".csf,.json" hidden/>

      <div className="toolbar" aria-label={t("Document tools", "文件工具栏")}>
        {csfFile ? (
          <>
            <div className="file-status">
              <FileText size={15}/>
              <strong title={fileName}>{fileName}</strong>
              {hasDocumentChanges && <span className="modified-dot" title={t("Document changed", "文件已更改")} />}
            </div>
            <span className="toolbar-divider"/>
            <div className="row history-tools">
              <button className="control icon-control" onClick={handleUndo} disabled={historyIndex <= 0} title={t("Undo (Ctrl+Z)", "撤销 (Ctrl+Z)")}>
                <Undo2 size={15}/><span>{t("Undo", "撤销")}</span>
              </button>
              <button className="control icon-control" onClick={handleRedo} disabled={historyIndex >= history.length - 1} title={t("Redo (Ctrl+Y)", "重做 (Ctrl+Y)")}>
                <Redo2 size={15}/><span>{t("Redo", "重做")}</span>
              </button>
              <button className="control" onClick={handleReset} title={t("Close current file", "关闭当前文件")}><X size={14}/>{t("Close", "关闭")}</button>
            </div>
            <div className="row exports">
              <button className="control primary" onClick={handleExportCsf} title={t("Compile & Download RA2 string binary", "编译并下载红警2 CSF 二进制文件")}>
                <Download size={14}/>{t("Export .csf", "导出 .csf")}
              </button>
              <button className="control" onClick={handleExportJson} title={t("Download readable JSON backup", "下载可读的 JSON 备份格式")}>JSON</button>
            </div>
          </>
        ) : (
          <>
            <button className="control primary" onClick={() => fileInputRef.current?.click()}><Upload size={14}/>{t("Import File", "导入文件")}</button>
            <button className="control" onClick={createNewFile}><Plus size={14}/>{t("New file", "新建文件")}</button>
            <button className="control" onClick={loadSampleData}>{t("Sample table", "示例字表")}</button>
            <span className="toolbar-caption">{t("Local processing · .csf / .json", "本地解析 · .csf / .json")}</span>
          </>
        )}
      </div>

      {notification && (
        <div className={`notice ${notification.type}`} role={notification.type === "error" ? "alert" : "status"}>
          <Info size={14}/><span>{notification.text}</span>
          <button onClick={() => setNotification(null)} aria-label={t("Dismiss", "关闭通知")}><X size={15}/></button>
        </div>
      )}

      {confirmDialog.isOpen && (
        <div className="dialog-backdrop" onClick={() => setConfirmDialog(prev => ({ ...prev, isOpen: false }))}>
          <section className="dialog" role="dialog" aria-modal="true" aria-label={confirmDialog.title} onClick={e => e.stopPropagation()}>
            <h2>{confirmDialog.title}</h2>
            <p>{confirmDialog.message}</p>
            <div className="row dialog-actions">
              <button className="control" onClick={() => setConfirmDialog(prev => ({ ...prev, isOpen: false }))}>{t("Cancel", "取消")}</button>
              <button className="control primary" onClick={confirmDialog.onConfirm}>{t("Confirm", "确定")}</button>
            </div>
          </section>
        </div>
      )}

      <main>
        {!csfFile ? (
          <div className="start-workspace">
            <section className="panel start-panel">
              <div className="panel-heading"><h2>{t("Open string table", "打开字符串表")}</h2><span className="mono muted">CSF / JSON</span></div>
              <button className="import-area" onClick={() => fileInputRef.current?.click()}>
                <FileText size={38} strokeWidth={1.3}/>
                <strong>{t("Select a local CSF or JSON file", "选择本地 CSF 或 JSON 文件")}</strong>
                <span>{t("Files remain in your browser.", "文件仅在浏览器内处理。")}</span>
                <span className="control primary"><Upload size={14}/>{t("Choose file", "选择文件")}</span>
              </button>
              <div className="start-actions row">
                <button className="control" onClick={createNewFile}><Plus size={14}/>{t("New file", "新建文件")}</button>
                <button className="control" onClick={loadSampleData}>{t("Load sample", "加载示例")}</button>
              </div>
            </section>
            <aside className="panel format-panel">
              <section className="section">
                <h2>{t("Supported format", "格式说明")}</h2>
                <dl className="format-dl">
                  <div><dt>{t("Files", "文件")}</dt><dd>.csf / .json</dd></div>
                  <div><dt>{t("Main text", "正文")}</dt><dd>UTF-16LE</dd></div>
                  <div><dt>{t("Keys / extras", "键名 / 附加值")}</dt><dd>8-bit</dd></div>
                  <div><dt>{t("Records", "记录")}</dt><dd>LBL · RTS · WRTS</dd></div>
                </dl>
                <p className="caption">{t("For Red Alert 2 and Yuri's Revenge string tables. Malformed or multi-string labels are rejected to avoid data loss.", "适用于红警 2 与尤里的复仇的字符串表。拒绝损坏文件与多字符串标签，避免数据丢失。")}</p>
              </section>
              <section className="section">
                <h2>{t("Workflow", "操作流程")}</h2>
                <ol className="workflow">
                  <li>{t("Import a source file or start a new table", "导入原始文件或新建字表")}</li>
                  <li>{t("Search, edit and review string entries", "搜索、编辑并检查字符串")}</li>
                  <li>{t("Export CSF or back up as JSON", "导出 CSF 或以 JSON 备份")}</li>
                </ol>
              </section>
            </aside>
          </div>
        ) : (
          <>
            <div className="document-strip" aria-label={t("Document details", "文件信息")}>
              <div><small>{t("STRINGS", "字符串")}</small><strong>{csfFile.labels.length.toLocaleString()}</strong></div>
              <div><small>{t("MATCHED", "匹配")}</small><strong>{filteredLabels.length.toLocaleString()}</strong></div>
              <div><small>{t("MODIFIED", "已修改")}</small><strong>{modifiedIds.size.toLocaleString()}</strong></div>
              <div><small>{t("CATEGORIES", "分类")}</small><strong>{sortedCategories.length.toLocaleString()}</strong></div>
              <div><small>{t("FORMAT", "格式")}</small><strong className="small-value">CSF v{csfFile.version}</strong></div>
            </div>

            <div className="workspace">
              <section className="panel navigator" aria-label={t("String navigator", "字条导航")}>
                <div className="panel-heading">
                  <h2><span className="step">01</span> {t("String table", "字符串表")}</h2>
                  <button className="control primary small" onClick={handleAddLabel} title={t("Insert a brand new label at top", "在列表最上方插入全新字符串字条")}><Plus size={14}/>{t("Add Label", "新建字条")}</button>
                </div>
                <div className="filters">
                  <div className="search-box">
                    <Search size={15}/>
                    <input type="search" value={searchQuery} onChange={e => setSearchQuery(e.target.value)}
                      placeholder={t("Search string keys or translations...", "搜索 Key 键名或翻译文本...")}
                      aria-label={t("Search string keys or translations", "搜索键名或翻译文本")}/>
                    {searchQuery && <button onClick={() => setSearchQuery("")} aria-label={t("Clear search", "清除搜索")}><X size={14}/></button>}
                  </div>
                  <div className="filter-row">
                    <div className="row">
                      <span className="caption">{t("Search", "范围")}</span>
                      <div className="segments">
                        {(["both","name","value"] as const).map(scope => <button key={scope} className="segment" aria-pressed={searchIn === scope} onClick={() => setSearchIn(scope)}>{scope === "both" ? t("All","全部") : scope === "name" ? t("Keys","键名") : t("Text","文本")}</button>)}
                      </div>
                    </div>
                    <div className="row">
                      <div className="segments">
                        <button className="segment" aria-pressed={viewMode === "categorized"} onClick={() => setViewMode("categorized")}>{t("Categories","分类")}</button>
                        <button className="segment" aria-pressed={viewMode === "flat"} onClick={() => setViewMode("flat")}>{t("Flat List","列表")}</button>
                      </div>
                    </div>
                  </div>
                  <div className="filter-row">
                    <div className="row">
                      <label className="check"><input type="checkbox" checked={filterHasExtra} onChange={e => setFilterHasExtra(e.target.checked)}/>{t("With Extra","含附加值")}</label>
                      <label className="check"><input type="checkbox" checked={filterModifiedOnly} onChange={e => setFilterModifiedOnly(e.target.checked)}/>{t("Modified","已修改")}</label>
                    </div>
                    {viewMode === "categorized" && <div className="row compact">
                      <button className="text-control" onClick={handleExpandAllCategories}>{t("Expand All","全展开")}</button>
                      <button className="text-control" onClick={handleCollapseAllCategories}>{t("Collapse All","全折叠")}</button>
                    </div>}
                  </div>
                </div>
                <div className="list-heading"><span>#</span><span>{t("KEY / TEXT","键名 / 正文预览")}</span><span>{t("FLAGS","标记")}</span></div>
                <div className="string-list">
                  {filteredLabels.length === 0 ? (
                    <div className="empty-list">{t("No results found","没有找到结果")}</div>
                  ) : viewMode === "flat" ? paginatedLabels.map(renderRow) : sortedCategories.map(category => {
                    const labels = labelsByCategory[category];
                    const expanded = !!expandedCategories[category];
                    return <div className="category" key={category}>
                      <button type="button" className="category-toggle" aria-expanded={expanded} onClick={() => handleToggleCategory(category)}>
                        <ChevronRight size={14} className={expanded ? "expanded" : ""}/><strong>{category}</strong><span>{labels.length}</span>
                      </button>
                      {expanded && labels.map(renderRow)}
                    </div>;
                  })}
                </div>
                <div className="panel-foot mono">
                  {viewMode === "flat" ? <>
                    <button className="control small" disabled={currentPage <= 1} onClick={() => handlePageChange(currentPage - 1)} title={t("Previous page","上一页")}><ChevronLeft size={14}/></button>
                    <span>{t("Page","页码")} <b>{currentPage}</b> / {totalPages}</span>
                    <button className="control small" disabled={currentPage >= totalPages} onClick={() => handlePageChange(currentPage + 1)} title={t("Next page","下一页")}><ChevronRight size={14}/></button>
                  </> : <>
                    <span>{sortedCategories.length} {t("categories","分类")}</span>
                    <span>{filteredLabels.length} / {csfFile.labels.length}</span>
                  </>}
                </div>
              </section>

              <aside className="panel inspector">
                <div className="panel-heading">
                  <h2><span className="step">02</span> {t("String inspector","字条编辑")}</h2>
                  {activeLabel && <div className="row compact">
                    <button className="control small" onClick={() => handleDuplicateLabel(activeLabel)} title={t("Clone this entry","复制并克隆本条字符串")}><Copy size={13}/>{t("Duplicate","克隆")}</button>
                    <button className="control danger small" onClick={() => removeLabel(activeLabel)} title={t("Remove this string","彻底删除本条字符串")}><Trash2 size={13}/>{t("Delete","删除")}</button>
                  </div>}
                </div>
                {activeLabel ? (
                  <div className="inspector-content">
                    <div className="entry-heading mono">
                      <span>{t("ENTRY","字条")} #{String(sourceIndex.get(activeLabel.id) ?? "").padStart(3,"0")}</span>
                      <span>{activeLabel.hasString === false ? "LBL" : labelHasExtraValue(activeLabel) ? "WRTS" : "RTS"}</span>
                      {modifiedIds.has(activeLabel.id) && <span className="accent">{t("Modified","已修改")}</span>}
                    </div>
                    <div className="field">
                      <label htmlFor="label-key">{t("Label identifier","键名标识符")} <span className="mono muted">8-bit</span></label>
                      <input id="label-key" className="mono" type="text" value={activeLabel.name} onChange={e => handleUpdateActiveLabel({ name:e.target.value })} placeholder="e.g. Name:E1"/>
                      <p className="caption">{t("Unique lookup key used by game configuration.","游戏配置中用于查找文本的唯一键名。")}</p>
                    </div>
                    <div className="field value-field">
                      <label htmlFor="label-value">{t("Localized text","本地化正文")} <span className="mono muted">{activeLabel.value.length} UTF-16</span></label>
                      <textarea id="label-value" value={activeLabel.value} onChange={e => handleUpdateActiveLabel({ value:e.target.value })}
                        placeholder={t("Type translated ingame text description...","在此处输入翻译后要在游戏里显示的文本...")} rows={9}/>
                      <p className="caption">{t("Unicode text; game-supported line breaks are retained.","支持 Unicode 文本，保留游戏支持的换行。")}</p>
                    </div>
                    <div className="field">
                      <label htmlFor="label-extra">{t("Extra string","附加字符串")} <span className="mono muted">WRTS · 8-bit</span></label>
                      <input id="label-extra" className="mono" type="text" value={activeLabel.extraValue ?? ""} onChange={e => handleUpdateActiveLabel({ extraValue:e.target.value })}
                        placeholder={t("e.g. Special trigger metadata","例如特殊触发额外数据")}/>
                      <p className="caption">{t("Optional auxiliary 8-bit metadata.","选填附加 8 位元数据。")}</p>
                    </div>
                  </div>
                ) : (
                  <div className="inspector-content empty-list">{t("Select or add a string entry.","选择或新建一个字条。")}</div>
                )}
                <section className="meta">
                  <h2><span className="step">03</span> {t("File metadata","文件元数据")}</h2>
                  <div className="meta-fields">
                    <div className="field">
                      <label htmlFor="language-id">{t("Language ID","语言代码")}</label>
                      <select id="language-id" value={csfFile.language} onChange={e => handleLanguageChange(Number(e.target.value))}>
                        {LANGUAGES[csfFile.language] === undefined && <option value={csfFile.language}>{csfFile.language} - {t("Unknown / preserved","未知 / 已保留")}</option>}
                        {LANGUAGE_LIST.map(lang => <option key={lang.id} value={lang.id}>{lang.id} - {lang.name}</option>)}
                      </select>
                    </div>
                    <div className="field">
                      <label htmlFor="format-version">{t("Format version","格式版本")}</label>
                      <input id="format-version" className="mono" type="number" min={0} max={0xFFFFFFFF} step={1} value={csfFile.version} onChange={e => handleVersionChange(e.target.valueAsNumber)}/>
                    </div>
                    <div className="field">
                      <label>{t("Reserved","保留字段")}</label>
                      <output className="reserved mono">0x{(csfFile.reserved ?? 0).toString(16).padStart(8,"0").toUpperCase()}</output>
                    </div>
                  </div>
                </section>
                <details className="shortcuts">
                  <summary>{t("Keyboard shortcuts","快捷键")}</summary>
                  <div className="shortcut-grid">
                    <span><kbd>↑</kbd><kbd>↓</kbd>{t("Select entry","切换字条")}</span>
                    <span><kbd>Tab</kbd>{t("Next field","下一字段")}</span>
                    <span><kbd>Ctrl / ⌘ + Z</kbd>{t("Undo","撤销")}</span>
                    <span><kbd>Ctrl / ⌘ + Y</kbd>{t("Redo","重做")}</span>
                  </div>
                </details>
              </aside>
            </div>
          </>
        )}
      </main>
      <footer><span>CSF Editor · Lirt1218</span><span>{t("Local processing · No file uploads","本地处理 · 无需上传文件")} · <span className="mono">2026</span></span></footer>
    </div>
  );
}
