import React, { useState, useEffect, useRef } from "react";
import { 
  Plus, 
  Search, 
  Filter, 
  X, 
  CheckCircle2, 
  Eye, 
  Edit3, 
  Trash2, 
  QrCode, 
  PhoneCall, 
  AlertTriangle,
  GraduationCap, 
  Calendar, 
  FileCheck2, 
  DollarSign,
  Upload,
  FileSpreadsheet,
  ArrowDownToLine,
  RefreshCw,
  ChevronDown,
  Send,
  Check,
  Maximize2
} from "lucide-react";
import QRCode from "qrcode";
import * as XLSX from "xlsx";
import { Student, Batch, FeeInstallment, AttendanceRecord } from "../types";
import TimeInput from "./TimeInput";
import { authFetch, formatGrade, safeCell, sanitizeImportedText, getInstallmentDueDates } from "../utils";
import { writeBatch, doc, collection, serverTimestamp } from "firebase/firestore";
import { auth, db } from "../firebase";

interface StudentManagerViewProps {
  students: Student[];
  batches: Batch[];
  installments: FeeInstallment[];
  attendance: AttendanceRecord[];
  onAddStudent: (std: Partial<Student>) => Promise<any>;
  onUpdateStudent: (id: string, std: Partial<Student>) => Promise<any>;
  onDeleteStudent: (id: string) => Promise<any>;
  onPayInstallment: (instId: string, amount: number) => Promise<any>;
  autoOpenAdd?: boolean;
  onResetAutoOpenAdd?: () => void;
  onRefreshStudents?: () => Promise<void>;
  setStudents?: React.Dispatch<React.SetStateAction<Student[]>>;
  isSubscribed?: boolean;
  onSubscriptionBlocked?: () => void;
}

export default function StudentManagerView({ 
  students = [], 
  batches = [], 
  installments = [], 
  attendance = [], 
  onAddStudent, 
  onUpdateStudent, 
  onDeleteStudent,
  onPayInstallment,
  autoOpenAdd,
  onResetAutoOpenAdd,
  onRefreshStudents,
  setStudents,
  isSubscribed = true,
  onSubscriptionBlocked
}: StudentManagerViewProps) {
  
  // Search & Filters
  const [searchQuery, setSearchQuery] = useState("");
  const [gradeFilter, setGradeFilter] = useState("");
  const [batchFilter, setBatchFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");

  // Custom dropdown open states
  const [isAddClassDropdownOpen, setIsAddClassDropdownOpen] = useState(false);
  const [isEditClassDropdownOpen, setIsEditClassDropdownOpen] = useState(false);
  const [isFilterClassDropdownOpen, setIsFilterClassDropdownOpen] = useState(false);
  const [isFilterBatchDropdownOpen, setIsFilterBatchDropdownOpen] = useState(false);
  const [isImportBatchDropdownOpen, setIsImportBatchDropdownOpen] = useState(false);
  const [isAddBatchDropdownOpen, setIsAddBatchDropdownOpen] = useState(false);
  const [isEditBatchDropdownOpen, setIsEditBatchDropdownOpen] = useState(false);
  const [isAddPlanDropdownOpen, setIsAddPlanDropdownOpen] = useState(false);
  const [isEditPlanDropdownOpen, setIsEditPlanDropdownOpen] = useState(false);

  // Dropdown Refs
  const filterClassDropdownRef = useRef<HTMLDivElement>(null);
  const filterBatchDropdownRef = useRef<HTMLDivElement>(null);
  const importBatchDropdownRef = useRef<HTMLDivElement>(null);
  const addClassDropdownRef = useRef<HTMLDivElement>(null);
  const editClassDropdownRef = useRef<HTMLDivElement>(null);
  const addBatchDropdownRef = useRef<HTMLDivElement>(null);
  const editBatchDropdownRef = useRef<HTMLDivElement>(null);
  const addPlanDropdownRef = useRef<HTMLDivElement>(null);
  const editPlanDropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent | TouchEvent) {
      const target = event.target as Node;
      if (filterClassDropdownRef.current && !filterClassDropdownRef.current.contains(target)) {
        setIsFilterClassDropdownOpen(false);
      }
      if (filterBatchDropdownRef.current && !filterBatchDropdownRef.current.contains(target)) {
        setIsFilterBatchDropdownOpen(false);
      }
      if (importBatchDropdownRef.current && !importBatchDropdownRef.current.contains(target)) {
        setIsImportBatchDropdownOpen(false);
      }
      if (addClassDropdownRef.current && !addClassDropdownRef.current.contains(target)) {
        setIsAddClassDropdownOpen(false);
      }
      if (editClassDropdownRef.current && !editClassDropdownRef.current.contains(target)) {
        setIsEditClassDropdownOpen(false);
      }
      if (addBatchDropdownRef.current && !addBatchDropdownRef.current.contains(target)) {
        setIsAddBatchDropdownOpen(false);
      }
      if (editBatchDropdownRef.current && !editBatchDropdownRef.current.contains(target)) {
        setIsEditBatchDropdownOpen(false);
      }
      if (addPlanDropdownRef.current && !addPlanDropdownRef.current.contains(target)) {
        setIsAddPlanDropdownOpen(false);
      }
      if (editPlanDropdownRef.current && !editPlanDropdownRef.current.contains(target)) {
        setIsEditPlanDropdownOpen(false);
      }
    }

    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("touchstart", handleClickOutside);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("touchstart", handleClickOutside);
    };
  }, []);

  // Modals state
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [isEditId, setIsEditId] = useState<string | null>(null);
  const [isViewId, setIsViewId] = useState<string | null>(null);
  const [studentQrDataUrl, setStudentQrDataUrl] = useState<string>("");
  const [isQrModalOpen, setIsQrModalOpen] = useState<boolean>(false);
  const [qrDownloading, setQrDownloading] = useState<boolean>(false);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);

  // Form states for Add/Edit
  const [formName, setFormName] = useState("");
  const [formParentName, setFormParentName] = useState("");
  const [formParentMobile, setFormParentMobile] = useState("");
  const [formAlternateMobile, setFormAlternateMobile] = useState("");
  const [formGrade, setFormGrade] = useState("");
  const [formSchoolName, setFormSchoolName] = useState("");
  const [formSchoolTimingStart, setFormSchoolTimingStart] = useState("");
  const [formSchoolTimingEnd, setFormSchoolTimingEnd] = useState("");
  const [formPreferredTimingStart, setFormPreferredTimingStart] = useState("");
  const [formPreferredTimingEnd, setFormPreferredTimingEnd] = useState("");
  const [formReason, setFormReason] = useState("");
  const [formSubjects, setFormSubjects] = useState<string[]>([]);
  const [formAdmissionDate, setFormAdmissionDate] = useState("");
  const [formFeesAmount, setFormFeesAmount] = useState(15000);
  const [formFeesPlan, setFormFeesPlan] = useState<"quarterly" | "half-yearly">("quarterly");
  const [formBatchId, setFormBatchId] = useState("");
  const [formStatus, setFormStatus] = useState<"active" | "inactive">("active");
  const [editError, setEditError] = useState("");
  const [isSavingEdit, setIsSavingEdit] = useState(false);

  // Payment capture inside view profile modal
  const [paymentAmount, setPaymentAmount] = useState("");
  const [activePayingInstId, setActivePayingInstId] = useState<string | null>(null);

  // Bulk Student Import states
  const [isBulkOpen, setIsBulkOpen] = useState(false);
  const [selectedImportBatchId, setSelectedImportBatchId] = useState("");
  const [isImporting, setIsImporting] = useState(false);
  const [importingX, setImportingX] = useState(0);
  const [importingY, setImportingY] = useState(0);
  const [importSuccess, setImportSuccess] = useState("");
  const [importError, setImportError] = useState("");

  // Transfer Handshake States
  const [isTransferModalOpen, setIsTransferModalOpen] = useState(false);
  const [transferCode, setTransferCode] = useState("");
  const [transferPin, setTransferPin] = useState("");
  const [transferPreviewStudent, setTransferPreviewStudent] = useState<any | null>(null);
  const [transferPreviewLoading, setTransferPreviewLoading] = useState(false);
  const [transferPreviewError, setTransferPreviewError] = useState("");
  const [transferSuccessPin, setTransferSuccessPin] = useState<string | null>(null);
  const [transferLoading, setTransferLoading] = useState(false);
  const [transferSubmitSuccess, setTransferSubmitSuccess] = useState("");
  const [consentChecked, setConsentChecked] = useState(false);

  React.useEffect(() => {
    if (autoOpenAdd) {
      handleOpenAdd();
      if (onResetAutoOpenAdd) {
        onResetAutoOpenAdd();
      }
    }
  }, [autoOpenAdd]);

  // Background scroll lock effect when any dialog modal or profile view is active
  React.useEffect(() => {
    const isModalActive = !!isViewId || !!deleteConfirmId || !!isAddOpen || !!isEditId || !!isBulkOpen || isFilterClassDropdownOpen || isFilterBatchDropdownOpen || isQrModalOpen;
    if (isModalActive) {
      document.body.style.overflow = "hidden";
    } else {
      document.body.style.overflow = "";
    }
    return () => {
      document.body.style.overflow = "";
    };
  }, [isViewId, deleteConfirmId, isAddOpen, isEditId, isBulkOpen, isFilterClassDropdownOpen, isFilterBatchDropdownOpen, isQrModalOpen]);

  // Available standard classes in coaching institute
  const availableClasses = [
    "Grade 1",
    "Grade 2",
    "Grade 3",
    "Grade 4",
    "Grade 5",
    "Grade 6", 
    "Grade 7", 
    "Grade 8", 
    "Grade 9", 
    "Grade 10", 
    "Grade 11", 
    "Grade 11 (JEE)", 
    "Grade 11 (NEET)", 
    "Grade 12", 
    "Grade 12 (JEE)", 
    "Grade 12 (NEET)", 
    "Droppers / Repeaters"
  ];
  const availableSubjectsList = ["Mathematics", "Physics", "Chemistry", "Biology", "English", "Informatics Practices"];

  const sanitizeGrade = (c: string) => formatGrade(c);
  const handleOpenAdd = () => {
    setFormName("");
    setFormParentName("");
    setFormParentMobile("");
    setFormAlternateMobile("");
    setFormGrade("Grade 10");
    setFormSchoolName("");
    setFormSchoolTimingStart("08:00 AM");
    setFormSchoolTimingEnd("02:00 PM");
    setFormPreferredTimingStart("03:00 PM");
    setFormPreferredTimingEnd("05:00 PM");
    setFormReason("");
    setFormSubjects(["Mathematics"]);
    setFormAdmissionDate(new Date().toISOString().split("T")[0]);
    setFormFeesAmount(16000);
    setFormFeesPlan("quarterly");
    setFormBatchId("");
    setFormStatus("active");
    setIsAddOpen(true);
  };

  const handleFetchTransferPreview = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedCode = transferCode.trim();
    if (!cleanedCode) {
      setTransferPreviewError("Please enter the Student Unique Code.");
      return;
    }
    setTransferPreviewLoading(true);
    setTransferPreviewError("");
    setTransferPreviewStudent(null);
    try {
      const res = await authFetch("/api/transfers/lookup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ studentCode: cleanedCode })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.student) {
        throw new Error(data.error || "No student record found for the provided Unique Student Code.");
      }

      setTransferPreviewStudent({
        id: data.student.id,
        serialNo: data.student.serialNo || data.student.id,
        name: data.student.name || "",
        grade: data.student.grade || "",
        currentInstituteName: data.student.currentInstituteName || "Registered Institute",
        isOwnedByCurrentInstitute: Boolean(data.student.isOwnedByCurrentInstitute),
        isRequestTransfer: true
      });
    } catch (err: any) {
      console.error("Error fetching transfer preview:", err);
      setTransferPreviewError(err.message || "An error occurred. Please verify the code.");
    } finally {
      setTransferPreviewLoading(false);
    }
  };

  const handleConfirmTransfer = async () => {
    if (isSubscribed === false) {
      onSubscriptionBlocked?.();
      return;
    }
    if (!transferPreviewStudent || !auth.currentUser) return;
    if (transferPreviewStudent.isOwnedByCurrentInstitute) {
      setTransferPreviewError("This student is already enrolled in your institute.");
      return;
    }
    setTransferPreviewLoading(true);
    setTransferPreviewError("");
    try {
      const res = await authFetch("/api/transfers/request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ studentCode: transferPreviewStudent.id })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || "Failed to submit transfer request.");
      }

      setTransferSubmitSuccess(
        "Transfer request submitted successfully! Once approved by the student's current institute from their dashboard, the student will be transferred to your roster."
      );
      setTransferPreviewStudent(null);
      setTransferCode("");
      setConsentChecked(false);

      setTimeout(() => {
        setIsTransferModalOpen(false);
        setTransferSubmitSuccess("");
      }, 4000);
    } catch (err: any) {
      console.error("Error submitting transfer request:", err);
      setTransferPreviewError(err.message || "Failed to submit student transfer request. Please try again.");
    } finally {
      setTransferPreviewLoading(false);
    }
  };

  const handleOpenEdit = (student: Student) => {
    setFormName(student.name);
    setFormParentName(student.parentName);
    setFormParentMobile(student.parentMobile);
    setFormAlternateMobile(student.alternateMobile);
    setFormGrade(student.grade);
    setFormSchoolName(student.schoolName);

    let schoolStart = "08:00 AM";
    let schoolEnd = "02:00 PM";
    if (student.schoolTiming && student.schoolTiming.includes(" - ")) {
      const parts = student.schoolTiming.split(" - ");
      schoolStart = parts[0];
      schoolEnd = parts[1];
    } else if (student.schoolTiming) {
      schoolStart = student.schoolTiming;
    }

    let prefStart = "03:00 PM";
    let prefEnd = "05:00 PM";
    if (student.preferredTuitionTiming && student.preferredTuitionTiming.includes(" - ")) {
      const parts = student.preferredTuitionTiming.split(" - ");
      prefStart = parts[0];
      prefEnd = parts[1];
    } else if (student.preferredTuitionTiming) {
      prefStart = student.preferredTuitionTiming;
    }

    setFormSchoolTimingStart(schoolStart);
    setFormSchoolTimingEnd(schoolEnd);
    setFormPreferredTimingStart(prefStart);
    setFormPreferredTimingEnd(prefEnd);

    setFormReason(student.reasonForPreferredTiming);
    setFormSubjects(student.subjects);
    setFormAdmissionDate(student.admissionDate);
    setFormFeesAmount(Number(student.totalFee ?? student.totalFees ?? student.feesAmount ?? 0) || 0);
    setFormFeesPlan((student.paymentTerms ?? student.feesPlan) === "half-yearly" ? "half-yearly" : "quarterly");
    setFormBatchId(student.batchId || "");
    setFormStatus(student.status);
    setEditError("");
    setIsEditId(student.id);
  };

  const handleAddSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubscribed === false) {
      onSubscriptionBlocked?.();
      setIsAddOpen(false);
      return;
    }

    const payload = {
      id: "STD-" + Math.random().toString(36).substr(2, 6).toUpperCase(),
      name: formName,
      gradeLevel: formGrade || "",
      parentName: formParentName || "",
      parentMobile: formParentMobile,
      alternateMobile: formAlternateMobile || "",
      schoolName: formSchoolName || "",
      totalFees: Number(formFeesAmount) || 0,
      totalFee: Number(formFeesAmount) || 0,
      batchId: formBatchId === "unassigned" ? "" : formBatchId,
      status: "active" as const,
      // Legacy compatibility keys to prevent display issues
      grade: formGrade || "",
      feesAmount: Number(formFeesAmount) || 0,
      feesPlan: formFeesPlan,
      paymentTerms: formFeesPlan,
      admissionDate: formAdmissionDate,
      schoolTiming: "",
      preferredTuitionTiming: "",
      reasonForPreferredTiming: "",
      subjects: []
    };
    await onAddStudent(payload);
    setIsAddOpen(false);
  };

  const handleEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubscribed === false) {
      onSubscriptionBlocked?.();
      setIsEditId(null);
      return;
    }
    if (!isEditId) return;

    const payload = {
      name: formName,
      parentName: formParentName,
      parentMobile: formParentMobile,
      alternateMobile: formAlternateMobile,
      grade: formGrade,
      gradeLevel: formGrade,
      schoolName: formSchoolName,
      feesAmount: Number(formFeesAmount) || 0,
      totalFees: Number(formFeesAmount) || 0,
      totalFee: Number(formFeesAmount) || 0,
      feesPlan: formFeesPlan,
      paymentTerms: formFeesPlan,
      batchId: formBatchId === "unassigned" || !formBatchId ? "" : formBatchId,
      status: formStatus,
      admissionDate: formAdmissionDate,
      schoolTiming: "",
      preferredTuitionTiming: "",
      reasonForPreferredTiming: "",
      subjects: []
    };
    setEditError("");
    setIsSavingEdit(true);
    try {
      await onUpdateStudent(isEditId, payload);
      setIsEditId(null);
    } catch (err: any) {
      console.error("[StudentEditModal] Failed to save student changes:", err);
      setEditError(err?.message || "Failed to save student changes. Check console for details.");
    } finally {
      setIsSavingEdit(false);
    }
  };

  const handleToggleSubject = (subject: string) => {
    setFormSubjects((prev) => 
      prev.includes(subject) 
        ? prev.filter((s) => s !== subject) 
        : [...prev, subject]
    );
  };

  const handlePayInstallmentSubmit = async (instId: string) => {
    const amt = Number(paymentAmount);
    if (isNaN(amt) || amt <= 0) return;
    await onPayInstallment(instId, amt);
    setActivePayingInstId(null);
    setPaymentAmount("");
  };

  const handleDownloadSampleCSV = () => {
    const headers = [
      "Student Full Name",
      "Class Level",
      "Parent Name",
      "Parent WhatsApp Mobile",
      "Alternate Mobile",
      "School Name",
      "Total Term Fees"
    ];
    const csvContent = `${headers.map(safeCell).join(",")}\n`;
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.setAttribute("href", url);
    link.setAttribute("download", "student_bulk_import_template.csv");
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleExportAttendanceCSV = () => {
    if (!activeViewStudent) return;
    
    const headers = ["Date", "Status", "Student Name", "Class Level", "Parent Name", "WhatsApp Mobile"];
    const rows = activeViewAttendance.length > 0 
      ? activeViewAttendance.map(rec => [
          rec.date,
          rec.status,
          activeViewStudent.name,
          activeViewStudent.grade || "",
          activeViewStudent.parentName || "",
          activeViewStudent.parentMobile || ""
        ])
      : [
          ["N/A", "No Attendance Marked Yet", activeViewStudent.name, activeViewStudent.grade || "", activeViewStudent.parentName || "", activeViewStudent.parentMobile || ""]
        ];
    
    const csvContent = [
      headers.map(safeCell).join(","),
      ...rows.map(row => row.map(val => safeCell(val)).join(","))
    ].join("\n");
    
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.setAttribute("href", url);
    link.setAttribute("download", `${activeViewStudent.name.toLowerCase().replace(/\s+/g, "_")}_attendance_history.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const parseSheetMatrix = (matrix: unknown[][]) => {
    if (!Array.isArray(matrix) || matrix.length < 2) {
      throw new Error("The uploaded file must include a header row and at least one student row.");
    }

    const rawHeaderRow = Array.isArray(matrix[0]) ? matrix[0] : [];
    const headers = rawHeaderRow.map((h) => sanitizeImportedText(h).toLowerCase());

    const studentNameIdx = headers.indexOf("student full name");
    const classLevelIdx = headers.indexOf("class level");
    const parentNameIdx = headers.indexOf("parent name");
    const parentMobileIdx = headers.indexOf("parent whatsapp mobile");
    const alternateMobileIdx = headers.indexOf("alternate mobile");
    const schoolNameIdx = headers.indexOf("school name");
    const totalFeesIdx = headers.indexOf("total term fees");

    const missingHeaders: string[] = [];
    if (studentNameIdx === -1) missingHeaders.push('"Student Full Name"');
    if (parentMobileIdx === -1) missingHeaders.push('"Parent WhatsApp Mobile"');
    if (missingHeaders.length > 0) {
      throw new Error(
        `Missing required column header(s): ${missingHeaders.join(" and ")}. Please download and use the provided template.`
      );
    }

    const results: Array<{
      studentName: string;
      gradeLevel: string;
      parentName: string;
      parentMobile: string;
      alternateMobile: string;
      schoolName: string;
      totalFees: number;
    }> = [];
    const rowErrors: string[] = [];

    for (let i = 1; i < matrix.length; i++) {
      const cells = Array.isArray(matrix[i]) ? matrix[i] : [];
      const isRowEmpty = cells.every((c) => sanitizeImportedText(c) === "");
      if (isRowEmpty) continue;

      const rowNum = i + 1;
      const studentName = sanitizeImportedText(cells[studentNameIdx]);
      const parentMobileRaw = sanitizeImportedText(cells[parentMobileIdx]);
      const parentMobileDigits = parentMobileRaw.replace(/\D/g, "");

      if (!studentName || studentName.length < 2) {
        rowErrors.push(`Row ${rowNum}: "Student Full Name" is missing or too short.`);
        continue;
      }
      if (!parentMobileDigits || parentMobileDigits.length < 10) {
        rowErrors.push(`Row ${rowNum}: "Parent WhatsApp Mobile" must contain at least 10 digits.`);
        continue;
      }

      const gradeLevel = classLevelIdx !== -1 ? sanitizeImportedText(cells[classLevelIdx]) : "";
      const parentName = parentNameIdx !== -1 ? sanitizeImportedText(cells[parentNameIdx]) : "";
      const alternateMobileRaw = alternateMobileIdx !== -1 ? sanitizeImportedText(cells[alternateMobileIdx]) : "";
      const alternateMobile = alternateMobileRaw.replace(/\D/g, "");
      const schoolName = schoolNameIdx !== -1 ? sanitizeImportedText(cells[schoolNameIdx]) : "";
      const totalFeesRaw = totalFeesIdx !== -1 ? sanitizeImportedText(cells[totalFeesIdx]).replace(/,/g, "") : "";
      let totalFees = 0;
      if (totalFeesRaw !== "") {
        const parsedFee = Number(totalFeesRaw);
        if (!Number.isFinite(parsedFee) || parsedFee < 0) {
          rowErrors.push(`Row ${rowNum}: "Total Term Fees" must be a non-negative number.`);
          continue;
        }
        totalFees = parsedFee;
      }

      results.push({
        studentName,
        gradeLevel,
        parentName,
        parentMobile: parentMobileDigits,
        alternateMobile,
        schoolName,
        totalFees
      });
    }

    if (rowErrors.length > 0) {
      const preview = rowErrors.slice(0, 5).join(" ");
      const remaining = rowErrors.length > 5 ? ` (and ${rowErrors.length - 5} more issue(s))` : "";
      throw new Error(`Import rejected due to malformed row(s): ${preview}${remaining}`);
    }

    return results;
  };

  const handleFileUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    if (isSubscribed === false) {
      onSubscriptionBlocked?.();
      event.target.value = "";
      return;
    }
    const file = event.target.files?.[0];
    if (!file) return;

    if (!selectedImportBatchId) {
      setImportError("Please select a target batch first from the dropdown.");
      event.target.value = "";
      return;
    }

    // Strict client-side file extension & size validation before parsing (no server/Storage upload)
    const MAX_FILE_SIZE_BYTES = 2 * 1024 * 1024; // 2 MB
    const allowedExtensions = ["csv", "xlsx", "xls"];
    const ext = file.name.includes(".") ? file.name.split(".").pop()?.toLowerCase() || "" : "";
    if (!allowedExtensions.includes(ext)) {
      setImportError("Unsupported file type. Please upload only .csv, .xlsx, or .xls files.");
      event.target.value = "";
      return;
    }
    if (file.size === 0) {
      setImportError("The selected file is empty. Please choose a valid spreadsheet file.");
      event.target.value = "";
      return;
    }
    if (file.size > MAX_FILE_SIZE_BYTES) {
      setImportError("File exceeds the 2 MB size limit. Please split the spreadsheet and try again.");
      event.target.value = "";
      return;
    }

    setImportError("");
    setImportSuccess("");
    setIsImporting(true);
    setImportingX(0);
    setImportingY(0);

    try {
      // Parse strictly client-side in browser memory
      let workbook: XLSX.WorkBook;
      if (ext === "csv") {
        const csvText = await file.text();
        workbook = XLSX.read(csvText, {
          type: "string",
          raw: false,
          cellFormula: false,
          cellHTML: false,
        });
      } else {
        const buffer = await file.arrayBuffer();
        workbook = XLSX.read(buffer, {
          type: "array",
          raw: false,
          cellFormula: false,
          cellHTML: false,
        });
      }

      const firstSheetName = workbook.SheetNames[0];
      if (!firstSheetName || !workbook.Sheets[firstSheetName]) {
        throw new Error("No worksheet found inside the uploaded file.");
      }

      const matrix = XLSX.utils.sheet_to_json<unknown[]>(workbook.Sheets[firstSheetName], {
        header: 1,
        raw: false,
        defval: "",
      });

      const parsedRows = parseSheetMatrix(matrix);
      if (parsedRows.length === 0) {
        throw new Error("No valid student records found. Please check your file rows and try again.");
      }

      const totalRecords = parsedRows.length;
      setImportingY(totalRecords);

      const instituteId = auth.currentUser?.uid;
      if (!instituteId) {
        throw new Error("Admin identifier context missing. Try logging in again.");
      }

      const selectedBatchObj = batches.find((b) => b.id === selectedImportBatchId) as any;
      const newlyImportedStudents: Student[] = [];
      const createdAtIso = new Date().toISOString();
      const admissionDateIso = createdAtIso.split("T")[0];

      // Safe Firestore batch chunking capped at 450 total writes per writeBatch (safely below Firestore's 500-writes limit).
      // Students with fees create 1 student doc + up to 4 quarterly installment docs (5 writes/student => 90 students/batch).
      // Students without fees create 1 write/student (450 students/batch).
      const MAX_WRITES_PER_BATCH = 450;
      const dueDates = getInstallmentDueDates(admissionDateIso, "quarterly");
      const numInstallments = dueDates.length;

      let batch = writeBatch(db);
      let writesInBatch = 0;
      let committedCount = 0;

      const commitCurrentBatch = async () => {
        if (writesInBatch === 0) return;
        await batch.commit();
        batch = writeBatch(db);
        writesInBatch = 0;
        setImportingX(committedCount);
      };

      for (let i = 0; i < parsedRows.length; i++) {
        const row = parsedRows[i];
        const canonicalTotalFee = Math.max(0, Math.round(Number(row.totalFees) || 0));
        const plannedFeeWrites = canonicalTotalFee > 0 ? numInstallments : 0;
        const writesForRow = 1 + plannedFeeWrites;

        if (writesInBatch > 0 && writesInBatch + writesForRow > MAX_WRITES_PER_BATCH) {
          await commitCurrentBatch();
        }

        const studentDocRef = doc(collection(db, "students"));
        const studentId = studentDocRef.id;
        const selectedBatch = selectedBatchObj || {};
        const rawValue =
          row.gradeLevel ||
          selectedBatch.class ||
          selectedBatch.classLevel ||
          selectedBatch.targetGrade ||
          selectedBatch.targetClass ||
          selectedBatch.grade ||
          selectedBatch.gradeLevel ||
          "";
        const matchNumbers = String(rawValue).match(/\d+/);
        const pureGradeNumber = matchNumbers ? matchNumbers[0] : "10";
        const finalizedGradeString = `Grade ${pureGradeNumber}`;

        const studentPayload: Student = {
          id: studentId,
          docId: studentId,
          serialNo: studentId,
          name: row.studentName,
          gradeLevel: finalizedGradeString,
          grade: finalizedGradeString,
          parentName: row.parentName,
          parentMobile: row.parentMobile,
          alternateMobile: row.alternateMobile,
          schoolName: row.schoolName,
          totalFee: canonicalTotalFee,
          totalFees: canonicalTotalFee,
          feesAmount: canonicalTotalFee,
          paidAmount: 0,
          pendingFee: canonicalTotalFee,
          batchId: selectedImportBatchId,
          instituteId,
          status: "active" as const,
          schoolTiming: "",
          preferredTuitionTiming: "",
          reasonForPreferredTiming: "",
          subjects: [],
          admissionDate: admissionDateIso,
          feesPlan: "quarterly" as const,
          paymentTerms: "quarterly" as const,
          createdAt: createdAtIso
        };

        batch.set(studentDocRef, {
          ...studentPayload,
          deleted_status: 0,
          isDeleted: false,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp()
        });
        writesInBatch += 1;
        newlyImportedStudents.push(studentPayload);

        // Layer 6: create accompanying quarterly fees/{feeId} installments so Fees Folder & Billings Ledger update immediately
        if (canonicalTotalFee > 0) {
          const baseAmount = Math.floor(canonicalTotalFee / numInstallments);
          const remainder = canonicalTotalFee - baseAmount * numInstallments;

          for (let instIdx = 1; instIdx <= numInstallments; instIdx++) {
            const instAmount = instIdx === numInstallments ? baseAmount + remainder : baseAmount;
            if (instAmount <= 0) continue;
            const feeDocId = `INST-${studentId}-${instIdx}`;
            const feeDueDate = dueDates[instIdx - 1] || admissionDateIso;
            batch.set(doc(db, "fees", feeDocId), {
              instituteId,
              studentId,
              studentName: row.studentName,
              totalFee: canonicalTotalFee,
              paymentTerms: "quarterly",
              installmentNumber: instIdx,
              amount: instAmount,
              dueAmount: instAmount,
              pendingAmount: instAmount,
              dueDate: feeDueDate,
              status: "Unpaid",
              paidAmount: 0,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp()
            });
            writesInBatch += 1;
          }
        }

        committedCount += 1;
      }

      await commitCurrentBatch();

      setImportSuccess(`Successfully imported ${totalRecords} student${totalRecords === 1 ? "" : "s"} with fee records!`);
      setSelectedImportBatchId("");

      if (setStudents) {
        setStudents((prev) => {
          const existingIds = new Set(prev.map((s) => s.id));
          const filteredNew = newlyImportedStudents.filter((s) => !existingIds.has(s.id));
          return [...prev, ...filteredNew];
        });
      }

      if (onRefreshStudents) {
        await onRefreshStudents();
      }
    } catch (err: any) {
      console.error("Bulk import error:", err);
      setImportError(err.message || "An error occurred while reading the file or saving students.");
    } finally {
      setIsImporting(false);
      event.target.value = "";
    }
  };

  // Filter students array
  const filteredStudents = students.filter((s) => {
    if (s.isDeleted === true || s.deleted_status === 1) return false;
    const query = searchQuery.toLowerCase();
    const matchesSearch = s.name.toLowerCase().includes(query) || s.parentName.toLowerCase().includes(query) || s.id.toLowerCase().includes(query);
    const matchesGrade = gradeFilter === "" || s.grade === gradeFilter;
    const matchesBatch = batchFilter === "" || s.batchId === batchFilter;
    const matchesStatus = statusFilter === "" || s.status === statusFilter;
    return matchesSearch && matchesGrade && matchesBatch && matchesStatus;
  });

  const activeViewStudent = students.find((s) => s.id === isViewId);
  const activeViewIdSet = new Set(
    activeViewStudent
      ? [
          activeViewStudent.id,
          activeViewStudent.docId || "",
          activeViewStudent.serialNo !== undefined && activeViewStudent.serialNo !== null
            ? String(activeViewStudent.serialNo)
            : ""
        ].filter(Boolean)
      : []
  );
  const activeViewInstallments = activeViewStudent
    ? installments
        .filter((i) => activeViewIdSet.has(i.studentId))
        .sort((a, b) => a.installmentNumber - b.installmentNumber)
    : [];
  const activeViewAttendance = activeViewStudent
    ? attendance.filter((a) => a.studentId === activeViewStudent.id).sort((a, b) => b.date.localeCompare(a.date))
    : [];

  // Build non-sensitive unique QR payload for the active student
  const getStudentQrPayload = (student: Student) =>
    JSON.stringify({
      type: "classetu_student",
      studentId: student.id,
      instituteId: student.instituteId || auth.currentUser?.uid || ""
    });

  useEffect(() => {
    let cancelled = false;
    if (!activeViewStudent) {
      setStudentQrDataUrl("");
      setIsQrModalOpen(false);
      return;
    }

    const payload = getStudentQrPayload(activeViewStudent);
    QRCode.toDataURL(payload, {
      errorCorrectionLevel: "M",
      margin: 2,
      width: 512,
      color: {
        dark: "#0f172a",
        light: "#ffffff"
      }
    })
      .then((url) => {
        if (!cancelled) setStudentQrDataUrl(url);
      })
      .catch((err) => {
        console.error("Failed to generate student QR code:", err);
        if (!cancelled) setStudentQrDataUrl("");
      });

    return () => {
      cancelled = true;
    };
  }, [activeViewStudent?.id, activeViewStudent?.instituteId]);

  const handleDownloadStudentQr = async (student: Student) => {
    try {
      setQrDownloading(true);
      const qrData = await QRCode.toDataURL(getStudentQrPayload(student), {
        errorCorrectionLevel: "H",
        margin: 2,
        width: 480,
        color: {
          dark: "#0f172a",
          light: "#ffffff"
        }
      });

      const canvas = document.createElement("canvas");
      const width = 600;
      const height = 760;
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      // White card background
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, width, height);

      // Emerald top header bar
      ctx.fillStyle = "#059669";
      ctx.fillRect(0, 0, width, 118);

      ctx.fillStyle = "#ffffff";
      ctx.font = "bold 28px sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("ClasSetu • Student ID QR", width / 2, 54);

      ctx.fillStyle = "#d1fae5";
      ctx.font = "600 18px sans-serif";
      ctx.fillText(student.gradeLevel || student.grade || "Student", width / 2, 90);

      // Draw QR image
      const img = new Image();
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = (e) => reject(e);
        img.src = qrData;
      });
      ctx.drawImage(img, (width - 420) / 2, 150, 420, 420);

      // Border around QR
      ctx.strokeStyle = "#e2e8f0";
      ctx.lineWidth = 3;
      ctx.strokeRect((width - 420) / 2 - 6, 144, 432, 432);

      // Student name & ID footer
      ctx.fillStyle = "#0f172a";
      ctx.font = "bold 30px sans-serif";
      ctx.fillText(student.name, width / 2, 628);

      ctx.fillStyle = "#047857";
      ctx.font = "bold 22px monospace";
      ctx.fillText(`ID: ${student.id}`, width / 2, 668);

      ctx.fillStyle = "#64748b";
      ctx.font = "500 15px sans-serif";
      ctx.fillText("Scan to verify student identity", width / 2, 712);

      const safeName = student.name.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "") || "student";
      const link = document.createElement("a");
      link.href = canvas.toDataURL("image/png");
      link.download = `${safeName}_${student.id}_QR.png`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } catch (err) {
      console.error("Failed to download student QR code:", err);
    } finally {
      setQrDownloading(false);
    }
  };

  return (
    <div className="space-y-6">
      
      {/* Title block */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-2xl font-bold text-slate-800">
            Student Admissions Database
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Query student profile folders, schedule capacities, registration statuses, and custom tuition fee logs.
          </p>
        </div>
        <div className="flex flex-col sm:flex-row items-center gap-2 w-full sm:w-auto">
          <button
            onClick={() => {
              setIsBulkOpen(!isBulkOpen);
              setImportError("");
              setImportSuccess("");
            }}
            className={`font-semibold py-2 px-4 rounded-xl flex items-center justify-center gap-2 text-sm transition-all cursor-pointer w-full sm:w-auto ${
              isBulkOpen 
                ? "bg-emerald-50 text-emerald-700 border border-emerald-200" 
                : "bg-slate-100 hover:bg-slate-200 text-slate-700 border border-transparent shadow-sm"
            }`}
          >
            <FileSpreadsheet className="w-4 h-4" /> Bulk Import
          </button>
          <button 
            onClick={handleOpenAdd}
            className="bg-emerald-600 hover:bg-emerald-700 text-white font-semibold py-2 px-4 rounded-xl flex items-center gap-2 text-sm shadow-md hover:shadow-emerald-100 transition-all cursor-pointer w-full sm:w-auto justify-center"
          >
            <Plus className="w-4 h-4" /> Onboard Student
          </button>
          <button 
            onClick={() => {
              setIsTransferModalOpen(true);
              setTransferCode("");
              setTransferPin("");
              setTransferPreviewStudent(null);
              setTransferPreviewError("");
              setTransferSubmitSuccess("");
            }}
            className="bg-indigo-600 hover:bg-indigo-700 text-white font-semibold py-2 px-4 rounded-xl flex items-center gap-2 text-sm shadow-md hover:shadow-indigo-100 transition-all cursor-pointer w-full sm:w-auto justify-center"
          >
            <RefreshCw className="w-4 h-4" /> Add Student via Transfer
          </button>
        </div>
      </div>

      {/* Bulk CSV Import Panel */}
      {isBulkOpen && (
        <div className="bg-slate-50 border border-slate-200/80 rounded-2xl p-6 space-y-4 shadow-sm animate-fade-in">
          <div className="flex justify-between items-center pb-2 border-b border-slate-200">
            <div className="flex items-center gap-2">
              <FileSpreadsheet className="w-5 h-5 text-emerald-600" />
              <h3 className="font-display font-bold text-slate-800 text-sm">Bulk Student Import Engine</h3>
            </div>
            <button 
              onClick={() => setIsBulkOpen(false)}
              className="text-slate-400 hover:text-slate-600 p-1 bg-white hover:bg-slate-100 rounded-lg transition-all"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-start">
            {/* Step 1 & 2: Batch context & Sample download */}
            <div className="space-y-4 col-span-1">
              <div>
                <label className="block text-xs font-bold text-slate-500 mb-2">
                  1. Target Batch Selection <span className="text-rose-500">*</span>
                </label>
                <div className="relative" ref={importBatchDropdownRef}>
                  <button
                    type="button"
                    onClick={() => setIsImportBatchDropdownOpen(!isImportBatchDropdownOpen)}
                    className="w-full px-4 py-2.5 bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500 text-slate-700 text-xs font-semibold flex items-center justify-between cursor-pointer"
                  >
                    <span className="truncate">
                      {selectedImportBatchId
                        ? (() => {
                            const b = batches.find((x) => x.id === selectedImportBatchId);
                            return b ? `${b.name} (${b.targetClass || "General"})` : "-- Choose a Class Batch --";
                          })()
                        : "-- Choose a Class Batch --"}
                    </span>
                    <ChevronDown className="w-3.5 h-3.5 text-slate-400 flex-shrink-0" />
                  </button>

                  {isImportBatchDropdownOpen && (
                    <div className="absolute left-0 mt-1 w-full bg-white border border-slate-200 rounded-xl shadow-xl z-40 max-h-56 overflow-y-auto py-1 divide-y divide-slate-50">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedImportBatchId("");
                          setIsImportBatchDropdownOpen(false);
                        }}
                        className={`w-full text-left px-4 py-2.5 hover:bg-slate-50 text-xs font-bold transition-all flex items-center justify-between cursor-pointer ${
                          !selectedImportBatchId ? "text-emerald-600 bg-emerald-50/20" : "text-slate-700"
                        }`}
                      >
                        <span>-- Choose a Class Batch --</span>
                        {!selectedImportBatchId && <Check className="w-3.5 h-3.5 text-emerald-600" />}
                      </button>
                      {batches.map((b) => {
                        const isSelected = selectedImportBatchId === b.id;
                        return (
                          <button
                            key={b.id}
                            type="button"
                            onClick={() => {
                              setSelectedImportBatchId(b.id);
                              setIsImportBatchDropdownOpen(false);
                            }}
                            className={`w-full text-left px-4 py-2.5 hover:bg-slate-50 text-xs font-bold transition-all flex items-center justify-between cursor-pointer ${
                              isSelected ? "text-emerald-600 bg-emerald-50/20" : "text-slate-700"
                            }`}
                          >
                            <span>{b.name} ({b.targetClass || "General"}) (Capacity: {b.capacity})</span>
                            {isSelected && <Check className="w-3.5 h-3.5 text-emerald-600" />}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
                <p className="text-[11px] text-slate-400 mt-1">
                  Students will be automatically routed into this specific classroom schedule.
                </p>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-500 mb-2">
                  2. Sample File Template
                </label>
                <button
                  type="button"
                  onClick={handleDownloadSampleCSV}
                  className="w-full bg-white hover:bg-slate-50 text-slate-700 py-2.5 px-4 rounded-xl border border-slate-200 hover:border-slate-300 transition-all font-semibold text-xs flex items-center justify-center gap-2 shadow-sm cursor-pointer"
                >
                  <ArrowDownToLine className="w-4 h-4 text-slate-500" /> Download Sample CSV Template
                </button>
                <p className="text-[11px] text-slate-400 mt-1">
                  Requires columns: <code>Student Full Name</code>, <code>Parent WhatsApp Mobile</code> (optional: <code>Class Level</code>, <code>Parent Name</code>, <code>Alternate Mobile</code>, <code>School Name</code>, <code>Total Term Fees</code>)
                </p>
              </div>
            </div>

            {/* Step 3: File drag and upload */}
            <div className="space-y-3 col-span-1">
              <label className="block text-xs font-bold text-slate-500">
                3. Upload & Import Sheet
              </label>
              
              <div className="relative">
                <input
                  type="file"
                  accept=".csv, .xlsx, .xls, application/vnd.openxmlformats-officedocument.spreadsheetml.sheet, application/vnd.ms-excel"
                  onChange={handleFileUpload}
                  id="csv-file-upload"
                  className="hidden"
                  disabled={!selectedImportBatchId || isImporting}
                />
                <label
                  htmlFor="csv-file-upload"
                  className={`flex flex-col items-center justify-center border-2 border-dashed rounded-2xl p-6 text-center transition-all ${
                    !selectedImportBatchId || isImporting
                      ? "bg-slate-100/50 border-slate-200 cursor-not-allowed opacity-60" 
                      : "bg-white border-emerald-200 hover:border-emerald-400 hover:bg-emerald-50/10 cursor-pointer"
                  }`}
                >
                  <Upload className={`w-8 h-8 mb-2 ${!selectedImportBatchId ? "text-slate-300" : "text-emerald-500"}`} />
                  <span className="text-xs font-bold text-slate-700">
                    {!selectedImportBatchId ? "Choose target batch first" : "Select CSV or Excel File"}
                  </span>
                  <span className="text-[10px] text-slate-400 mt-1">
                    Supports .csv, .xlsx, and .xls files (max 2 MB)
                  </span>
                </label>
              </div>

              <p className="text-[11px] text-slate-500 leading-relaxed">
                Upload up to 450 students per batch (.csv, .xlsx, or .xls, max 2 MB). Larger lists are automatically saved in batches.
              </p>

              {/* Error & Success States */}
              {importError && (
                <div className="bg-rose-50 border border-rose-100 text-rose-800 p-3 rounded-xl text-xs flex items-center gap-2 font-medium">
                  <AlertTriangle className="w-4 h-4 text-rose-500 flex-shrink-0" />
                  <span>{importError}</span>
                </div>
              )}

              {importSuccess && (
                <div className="bg-emerald-50 border border-emerald-100 text-emerald-850 p-3 rounded-xl text-xs flex items-center gap-2 font-medium">
                  <CheckCircle2 className="w-4 h-4 text-emerald-500 flex-shrink-0" />
                  <span>{importSuccess}</span>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Import Loader Overlay */}
      {isImporting && (
        <div className="fixed inset-0 bg-slate-900/75 backdrop-blur-md z-[60] flex flex-col items-center justify-center p-4">
          <div className="bg-white rounded-3xl p-8 max-w-sm w-full mx-auto text-center shadow-2xl border border-slate-100 space-y-4 animate-fade-in">
            <div className="relative w-16 h-16 mx-auto">
              <RefreshCw className="w-16 h-16 text-emerald-600 animate-spin" />
              <div className="absolute inset-0 flex items-center justify-center">
                <FileSpreadsheet className="w-6 h-6 text-emerald-700" />
              </div>
            </div>
            
            <div>
              <h3 className="font-display font-bold text-slate-800 text-base">Onboarding Student Directory</h3>
              <p className="text-xs text-slate-400 mt-1">Please keep this tab active while we structure accounts.</p>
            </div>

            <div className="bg-slate-50 rounded-2xl p-4 border border-slate-100">
              <p className="text-sm font-bold text-emerald-700 font-mono">
                {importingY > 0
                  ? `Uploading ${importingX} / ${importingY} students...`
                  : "Reading & validating spreadsheet..."}
              </p>
              {importingY > 450 && (
                <p className="text-[11px] font-medium text-slate-500 mt-1">
                  Batch {Math.min(Math.floor(importingX / 450) + 1, Math.ceil(importingY / 450))} of {Math.ceil(importingY / 450)}
                </p>
              )}
              <div className="w-full bg-slate-200 rounded-full h-2 mt-3 overflow-hidden">
                <div 
                  className="bg-emerald-600 h-2 rounded-full transition-all duration-300" 
                  style={{ width: `${importingY > 0 ? (importingX / importingY) * 100 : 0}%` }}
                ></div>
              </div>
            </div>
            <p className="text-[10px] text-slate-400 italic">Pushing data efficiently via segmented Cloud transactions</p>
          </div>
        </div>
      )}

      {/* Query Bar Cards */}
      <div className="bg-white p-4 rounded-2xl border border-slate-100 shadow-sm space-y-4">
        
        {/* Count display added here */}
        <div className="flex items-center text-xs font-semibold text-slate-500">
          <span>
            {batchFilter ? "Students in selected batch:" : "Total students matching filters:"}
            <span className="ml-2 px-2 py-0.5 bg-emerald-100 text-emerald-800 rounded-lg">{filteredStudents.length}</span>
          </span>
        </div>

        <div className="flex flex-col lg:flex-row gap-4">
          
          {/* Search box */}
          <div className="relative flex-1">
            <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
              <Search className="w-4 h-4" />
            </div>
            <input 
              type="text"
              placeholder="Search by student name, parent name, or registration ID..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-10 pr-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:bg-white transition-all placeholder:text-slate-400"
            />
          </div>

          {/* Inline filters */}
          <div className="grid grid-cols-2 gap-2 lg:w-64 text-xs font-semibold text-slate-600">
            
            {/* Class filter */}
            <div className="relative" ref={filterClassDropdownRef}>
              <button
                type="button"
                onClick={() => setIsFilterClassDropdownOpen(!isFilterClassDropdownOpen)}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-2 text-slate-700 text-xs font-semibold flex items-center justify-between gap-1.5 cursor-pointer hover:bg-slate-100 transition-colors"
              >
                <span className="truncate">{gradeFilter || "All Classes"}</span>
                <ChevronDown className="w-3.5 h-3.5 text-slate-400 flex-shrink-0" />
              </button>
              
              {isFilterClassDropdownOpen && (
                <>
                  <div 
                    className="fixed inset-0 bg-slate-900/15 backdrop-blur-[2px] z-40 cursor-default animate-fade-in touch-none overscroll-none select-none"
                    onClick={(e) => {
                      e.stopPropagation();
                      setIsFilterClassDropdownOpen(false);
                    }}
                    onTouchMove={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                    }}
                    onWheel={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                    }}
                  />
                  <div 
                    className="absolute left-0 mt-1 w-48 bg-white border border-slate-200 rounded-xl shadow-xl z-50 max-h-56 overflow-y-auto overscroll-contain touch-pan-y py-1 divide-y divide-slate-50 animate-fade-in"
                    onClick={(e) => e.stopPropagation()}
                    onTouchMove={(e) => e.stopPropagation()}
                    onWheel={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setGradeFilter("");
                        setIsFilterClassDropdownOpen(false);
                      }}
                      className={`w-full text-left px-4 py-2 hover:bg-slate-50 text-xs font-bold transition-all flex items-center justify-between cursor-pointer ${
                        !gradeFilter ? "text-emerald-600 bg-emerald-50/20" : "text-slate-700"
                      }`}
                    >
                      <span>All Classes</span>
                      {!gradeFilter && <Check className="w-3.5 h-3.5 text-emerald-600" />}
                    </button>
                    {availableClasses.map((item, index) => {
                      const isSelected = gradeFilter === item;
                      return (
                        <button
                          key={`${item}-${index}`}
                          type="button"
                          onClick={() => {
                            setGradeFilter(item);
                            setIsFilterClassDropdownOpen(false);
                          }}
                          className={`w-full text-left px-4 py-2 hover:bg-slate-50 text-xs font-bold transition-all flex items-center justify-between cursor-pointer ${
                            isSelected ? "text-emerald-600 bg-emerald-50/20" : "text-slate-700"
                          }`}
                        >
                          <span>{item}</span>
                          {isSelected && <Check className="w-3.5 h-3.5 text-emerald-600" />}
                        </button>
                      );
                    })}
                  </div>
                </>
              )}
            </div>

            {/* Batch filter */}
            <div className="relative" ref={filterBatchDropdownRef}>
              <button
                type="button"
                onClick={() => setIsFilterBatchDropdownOpen(!isFilterBatchDropdownOpen)}
                className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500 flex items-center justify-between gap-1.5 cursor-pointer max-w-[180px]"
              >
                <span className="truncate">
                  {batchFilter
                    ? (() => {
                        const b = batches.find((x) => x.id === batchFilter);
                        return b ? `${b.name} (${b.targetClass || "General"})` : "All Batches";
                      })()
                    : "All Batches"}
                </span>
                <ChevronDown className="w-3.5 h-3.5 text-slate-400 flex-shrink-0" />
              </button>

              {isFilterBatchDropdownOpen && (
                <>
                  <div 
                    className="fixed inset-0 bg-slate-900/15 backdrop-blur-[2px] z-40 cursor-default animate-fade-in touch-none overscroll-none select-none"
                    onClick={(e) => {
                      e.stopPropagation();
                      setIsFilterBatchDropdownOpen(false);
                    }}
                    onTouchMove={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                    }}
                    onWheel={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                    }}
                  />
                  <div 
                    className="absolute left-0 mt-1 w-56 bg-white border border-slate-200 rounded-xl shadow-xl z-50 max-h-56 overflow-y-auto overscroll-contain touch-pan-y py-1 divide-y divide-slate-50 animate-fade-in"
                    onClick={(e) => e.stopPropagation()}
                    onTouchMove={(e) => e.stopPropagation()}
                    onWheel={(e) => e.stopPropagation()}
                  >
                  <button
                    type="button"
                    onClick={() => {
                      setBatchFilter("");
                      setIsFilterBatchDropdownOpen(false);
                    }}
                    className={`w-full text-left px-4 py-2 hover:bg-slate-50 text-xs font-bold transition-all flex items-center justify-between cursor-pointer ${
                      !batchFilter ? "text-emerald-600 bg-emerald-50/20" : "text-slate-700"
                    }`}
                  >
                    <span>All Batches</span>
                    {!batchFilter && <Check className="w-3.5 h-3.5 text-emerald-600" />}
                  </button>
                  {batches.map((b) => {
                    const isSelected = batchFilter === b.id;
                    return (
                      <button
                        key={b.id}
                        type="button"
                        onClick={() => {
                          setBatchFilter(b.id);
                          setIsFilterBatchDropdownOpen(false);
                        }}
                        className={`w-full text-left px-4 py-2 hover:bg-slate-50 text-xs font-bold transition-all flex items-center justify-between cursor-pointer ${
                          isSelected ? "text-emerald-600 bg-emerald-50/20" : "text-slate-700"
                        }`}
                      >
                        <span className="truncate">{b.name} ({b.targetClass || "General"})</span>
                        {isSelected && <Check className="w-3.5 h-3.5 text-emerald-600" />}
                      </button>
                    );
                  })}
                </div>
              </>
            )}
          </div>

          </div>
        </div>
      </div>

      {/* Main Students Roster Grid / Table */}
      <div className="bg-white rounded-2xl border border-slate-100 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-slate-700">
            <thead className="bg-slate-50 text-slate-400 uppercase text-[10px] font-bold tracking-wider border-b border-slate-100">
              <tr>
                <th className="py-4 px-6">ID & Student</th>
                <th className="py-4 px-3">Class Level</th>
                <th className="py-4 px-3">Parent Details</th>
                <th className="py-4 px-3">Assigned Batch</th>
                <th className="py-4 px-6 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-50 text-sm">
              {filteredStudents.length === 0 ? (
                <tr>
                  <td colSpan={5} className="text-center py-12 text-slate-400">
                    <GraduationCap className="w-12 h-12 stroke-1 text-slate-300 mx-auto mb-2" />
                    No students matched the query parameters.
                  </td>
                </tr>
              ) : (
                filteredStudents.map((s) => {
                  const assignedBatch = batches.find((b) => b.id === s.batchId);
                  const filterBatch = batches.find((b) => b.id === batchFilter);
                  const selectedBatch = assignedBatch || filterBatch;
                  return (
                    <tr key={s.id} className="hover:bg-slate-50/50 transition-colors">
                      {/* ID and Name */}
                      <td className="py-4 px-6">
                        <div className="flex items-center gap-3">
                          <div className="w-9 h-9 bg-emerald-50 text-emerald-700 rounded-xl flex items-center justify-center font-bold text-xs uppercase font-mono shadow-inner border border-emerald-100">
                            {s.name.charAt(0)}
                          </div>
                          <div>
                            <span className="font-bold text-slate-800 text-sm hover:text-emerald-700 cursor-pointer block" onClick={() => setIsViewId(s.id)}>
                              {s.name}
                            </span>
                            <span className="text-[11px] font-mono text-slate-400 mt-0.5 block">{s.id}</span>
                          </div>
                        </div>
                      </td>

                      {/* Class */}
                      <td className="py-4 px-3 align-middle font-medium text-slate-600">
                        {sanitizeGrade(s.gradeLevel || s.grade || (selectedBatch as any)?.grade || (selectedBatch as any)?.gradeLevel || selectedBatch?.targetGrade || "Grade 10")}
                      </td>

                      {/* Parent Phone */}
                      <td className="py-4 px-3 align-middle">
                        <div className="text-xs text-slate-600 font-bold">{s.parentName}</div>
                        <div className="text-[11px] text-slate-400 flex items-center gap-1 mt-0.5">
                          <PhoneCall className="w-3 h-3 text-slate-300" /> {s.parentMobile}
                        </div>
                      </td>

                      {/* Batch */}
                      <td className="py-4 px-3 align-middle">
                        {assignedBatch ? (
                          <span className="bg-emerald-50 text-emerald-800 py-1 px-2 rounded-lg text-xs font-semibold border border-emerald-100 inline-block max-w-[150px] truncate">
                            {assignedBatch.name}
                          </span>
                        ) : (
                          <span className="bg-amber-50 text-amber-800 py-1 px-2 rounded-lg text-xs font-semibold border border-amber-100 inline-block">
                            Needs Assignment
                          </span>
                        )}
                      </td>

                      {/* Actions */}
                      <td className="py-4 px-6 text-right align-middle">
                        <div className="flex items-center justify-end gap-1">
                          <button 
                            onClick={() => setIsViewId(s.id)}
                            className="p-1 px-2.5 bg-slate-50 hover:bg-emerald-50 hover:text-emerald-700 text-slate-400 rounded-lg text-xs font-bold border border-slate-100 transition-all flex items-center gap-1 cursor-pointer"
                            title="View Profile Folder"
                          >
                            <Eye className="w-3.5 h-3.5" /> Details
                          </button>
                          
                          <button 
                            onClick={() => handleOpenEdit(s)}
                            className="p-1.5 bg-slate-50 hover:bg-indigo-50 hover:text-indigo-700 text-slate-400 rounded-lg border border-slate-100 transition-all cursor-pointer"
                            title="Edit Student Data"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>

                          <button 
                            onClick={() => {
                              setDeleteConfirmId(s.id);
                            }}
                            className="p-1.5 bg-slate-50 hover:bg-rose-50 hover:text-rose-700 text-slate-400 rounded-lg border border-slate-100 transition-all cursor-pointer"
                            title="Delete Student"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* --- ADD STUDENT MODAL/SHEET (OVERLAY/POPUP) --- */}
      {isAddOpen && (
        <div 
          className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-50 flex items-center justify-center p-4 select-none touch-none overscroll-none"
          onClick={(e) => {
            if (e.target === e.currentTarget) setIsAddOpen(false);
          }}
        >
          <div className="bg-white rounded-2xl shadow-2xl border border-emerald-100 w-full max-w-2xl max-h-[88vh] overflow-y-auto transform scale-100 transition-all animate-fade-in overscroll-contain touch-auto select-text">
            <div className="bg-emerald-gradient p-6 text-white flex justify-between items-center sticky top-0 z-10">
              <div className="flex items-center gap-2">
                <GraduationCap className="w-6 h-6" />
                <div>
                  <h3 className="font-display text-xl font-bold">Onboard New Tuitions Student</h3>
                  <p className="text-xs text-emerald-100/95 mt-1">Registers student data and auto-generates installment dues logs.</p>
                </div>
              </div>
              <button onClick={() => setIsAddOpen(false)} className="text-emerald-100 hover:text-white p-1 hover:bg-white/10 rounded-lg">
                <X className="w-6 h-6" />
              </button>
            </div>

            <form onSubmit={handleAddSubmit} className="p-8 space-y-6 text-slate-800">
              
              {/* Student & Academic Info */}
              <div className="space-y-4">
                <h4 className="text-xs font-bold text-slate-400 uppercase tracking-widest border-b border-slate-100 pb-1">1. Student & Academic Info</h4>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-slate-500 mb-2">Student Full Name</label>
                    <input 
                      type="text" 
                      required 
                      value={formName} 
                      onChange={(e) => setFormName(e.target.value)}
                      placeholder="e.g. Aarav Sharma"
                      className="w-full px-4 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:bg-white text-slate-800 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-500 mb-2">Class Level</label>
                    <div className="relative" ref={addClassDropdownRef}>
                      <button
                        type="button"
                        onClick={() => setIsAddClassDropdownOpen(!isAddClassDropdownOpen)}
                        className="w-full px-4 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:bg-white text-slate-800 text-sm font-semibold flex items-center justify-between cursor-pointer"
                      >
                        <span>{formGrade || "Select Class"}</span>
                        <ChevronDown className="w-4 h-4 text-slate-400" />
                      </button>
                      
                      {isAddClassDropdownOpen && (
                        <div className="absolute left-0 mt-1 w-full bg-white border border-slate-200 rounded-xl shadow-xl z-40 max-h-56 overflow-y-auto py-1 divide-y divide-slate-50">
                          {availableClasses.map((cl) => {
                            const isSelected = formGrade === cl;
                            return (
                              <button
                                key={cl}
                                type="button"
                                onClick={() => {
                                  setFormGrade(cl);
                                  setIsAddClassDropdownOpen(false);
                                }}
                                className={`w-full text-left px-4 py-2.5 hover:bg-slate-50 text-xs font-bold transition-all flex items-center justify-between cursor-pointer ${
                                  isSelected ? "text-emerald-600 bg-emerald-50/20" : "text-slate-700"
                                }`}
                              >
                                <span>{cl}</span>
                                {isSelected && <Check className="w-3.5 h-3.5 text-emerald-600" />}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-slate-500 mb-2">Assign Batch</label>
                    <div className="relative" ref={addBatchDropdownRef}>
                      <button
                        type="button"
                        onClick={() => setIsAddBatchDropdownOpen(!isAddBatchDropdownOpen)}
                        className="w-full px-4 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:bg-white text-slate-800 text-sm font-semibold flex items-center justify-between cursor-pointer"
                      >
                        <span>
                          {batches.find(b => b.id === formBatchId) 
                            ? `${batches.find(b => b.id === formBatchId)?.name} (${batches.find(b => b.id === formBatchId)?.targetClass || "General"})`
                            : "Unassigned"}
                        </span>
                        <ChevronDown className="w-4 h-4 text-slate-400" />
                      </button>
                      
                      {isAddBatchDropdownOpen && (
                        <div className="absolute left-0 mt-1 w-full bg-white border border-slate-200 rounded-xl shadow-xl z-40 max-h-56 overflow-y-auto py-1 divide-y divide-slate-50">
                          <button
                            type="button"
                            onClick={() => {
                              setFormBatchId("unassigned");
                              setIsAddBatchDropdownOpen(false);
                            }}
                            className={`w-full text-left px-4 py-2.5 hover:bg-slate-50 text-xs font-bold transition-all flex items-center justify-between cursor-pointer ${
                              formBatchId === "unassigned" || !formBatchId ? "text-emerald-600 bg-emerald-50/20" : "text-slate-700"
                            }`}
                          >
                            <span>Unassigned</span>
                            {(formBatchId === "unassigned" || !formBatchId) && <Check className="w-3.5 h-3.5 text-emerald-600" />}
                          </button>
                          {batches.filter((b) => {
                            const bTarget = b.targetClass || b.targetGrade;
                            if (!bTarget) return true;
                            return sanitizeGrade(bTarget) === sanitizeGrade(formGrade);
                          }).map((b) => {
                            const isSelected = formBatchId === b.id;
                            return (
                              <button
                                key={b.id}
                                type="button"
                                onClick={() => {
                                  setFormBatchId(b.id);
                                  setIsAddBatchDropdownOpen(false);
                                }}
                                className={`w-full text-left px-4 py-2.5 hover:bg-slate-50 text-xs font-bold transition-all flex items-center justify-between cursor-pointer ${
                                  isSelected ? "text-emerald-600 bg-emerald-50/20" : "text-slate-700"
                                }`}
                              >
                                <span>{b.name} ({b.targetClass || "General"})</span>
                                {isSelected && <Check className="w-3.5 h-3.5 text-emerald-600" />}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-500 mb-2">School Name <span className="text-slate-400 font-normal">(Optional)</span></label>
                    <input 
                      type="text" 
                      value={formSchoolName} 
                      onChange={(e) => setFormSchoolName(e.target.value)}
                      placeholder="e.g. St. Xavier's School"
                      className="w-full px-4 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500 text-slate-800 text-sm"
                    />
                  </div>
                </div>
              </div>

              {/* Parents Communication Info */}
              <div className="space-y-4">
                <h4 className="text-xs font-bold text-slate-400 uppercase tracking-widest border-b border-slate-100 pb-1">2. Parent & Contact Details</h4>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-slate-500 mb-2">Parent Name</label>
                    <input 
                      type="text" 
                      required 
                      value={formParentName} 
                      onChange={(e) => setFormParentName(e.target.value)}
                      placeholder="e.g. Rajesh Sharma"
                      className="w-full px-4 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500 text-slate-800 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-500 mb-2">Parent WhatsApp Mobile</label>
                    <input 
                      type="text" 
                      required 
                      value={formParentMobile} 
                      onChange={(e) => setFormParentMobile(e.target.value)}
                      placeholder="e.g. +91 99112 23344"
                      className="w-full px-4 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500 text-slate-800 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-500 mb-2">Alternate Mobile</label>
                    <input 
                      type="text" 
                      value={formAlternateMobile} 
                      onChange={(e) => setFormAlternateMobile(e.target.value)}
                      placeholder="e.g. +91 99112 23345"
                      className="w-full px-4 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500 text-slate-800 text-sm"
                    />
                  </div>
                </div>
              </div>

              {/* Fees & Billing Plans */}
              <div className="space-y-4">
                <h4 className="text-xs font-bold text-slate-400 uppercase tracking-widest border-b border-slate-100 pb-1">3. Installment Structuring</h4>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-slate-500 mb-2">Total Term Fees (INR)</label>
                    <input 
                      type="number" 
                      required 
                      value={formFeesAmount} 
                      onChange={(e) => setFormFeesAmount(Number(e.target.value))}
                      className="w-full px-4 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500 text-slate-800 text-sm font-bold font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-500 mb-2">Dues Installment Plans Choice</label>
                    <div className="relative" ref={addPlanDropdownRef}>
                      <button
                        type="button"
                        onClick={() => setIsAddPlanDropdownOpen(!isAddPlanDropdownOpen)}
                        className="w-full px-4 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:bg-white text-slate-800 text-sm font-bold text-emerald-800 flex items-center justify-between cursor-pointer"
                      >
                        <span>
                          {formFeesPlan === "quarterly" ? "Quarterly Plan (4 splits)" : "Half-Yearly Plan (2 splits)"}
                        </span>
                        <ChevronDown className="w-4 h-4 text-slate-400" />
                      </button>

                      {isAddPlanDropdownOpen && (
                        <div className="absolute left-0 mt-1 w-full bg-white border border-slate-200 rounded-xl shadow-xl z-40 py-1 divide-y divide-slate-50">
                          <button
                            type="button"
                            onClick={() => {
                              setFormFeesPlan("quarterly");
                              setIsAddPlanDropdownOpen(false);
                            }}
                            className={`w-full text-left px-4 py-2.5 hover:bg-slate-50 text-xs font-bold transition-all flex items-center justify-between cursor-pointer ${
                              formFeesPlan === "quarterly" ? "text-emerald-600 bg-emerald-50/20" : "text-slate-700"
                            }`}
                          >
                            <span>Quarterly Plan (4 splits)</span>
                            {formFeesPlan === "quarterly" && <Check className="w-3.5 h-3.5 text-emerald-600" />}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setFormFeesPlan("half-yearly");
                              setIsAddPlanDropdownOpen(false);
                            }}
                            className={`w-full text-left px-4 py-2.5 hover:bg-slate-50 text-xs font-bold transition-all flex items-center justify-between cursor-pointer ${
                              formFeesPlan === "half-yearly" ? "text-emerald-600 bg-emerald-50/20" : "text-slate-700"
                            }`}
                          >
                            <span>Half-Yearly Plan (2 splits)</span>
                            {formFeesPlan === "half-yearly" && <Check className="w-3.5 h-3.5 text-emerald-600" />}
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-500 mb-2">Admission / Regist Date</label>
                    <input 
                      type="date" 
                      required 
                      value={formAdmissionDate} 
                      onChange={(e) => setFormAdmissionDate(e.target.value)}
                      className="w-full px-4 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500 text-slate-800 text-sm font-mono"
                    />
                  </div>
                </div>
              </div>

              {/* Footer buttons */}
              <div className="flex gap-4 pt-4 border-t border-slate-100">
                <button 
                  type="button" 
                  onClick={() => setIsAddOpen(false)}
                  className="flex-1 bg-slate-100 hover:bg-slate-200 text-slate-700 py-3 rounded-xl font-bold transition-all cursor-pointer text-center text-sm"
                >
                  Cancel
                </button>
                <button 
                  type="submit" 
                  className="flex-1 bg-emerald-600 hover:bg-emerald-700 text-white py-3 rounded-xl font-bold transition-all hover:shadow-lg shadow-emerald-100 cursor-pointer text-center text-sm"
                >
                  Confirm Admission Onboarding
                </button>
              </div>

            </form>
          </div>
        </div>
      )}

      {/* --- EDIT STUDENT MODAL (OVERLAY/POPUP) --- */}
      {isEditId && (
        <div 
          className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-50 flex items-center justify-center p-4 select-none touch-none overscroll-none"
          onClick={(e) => {
            if (e.target === e.currentTarget) setIsEditId(null);
          }}
        >
          <div className="bg-white rounded-2xl shadow-2xl border border-emerald-100 w-full max-w-2xl max-h-[88vh] overflow-y-auto transform scale-100 transition-all animate-fade-in overscroll-contain touch-auto select-text">
            <div className="bg-emerald-gradient p-6 text-white flex justify-between items-center sticky top-0 z-10">
              <div className="flex items-center gap-2">
                <Edit3 className="w-5 h-5 animate-pulse" />
                <div>
                  <h3 className="font-display text-xl font-bold">Modify Student Folder</h3>
                  <p className="text-xs text-emerald-100">Instantly recalculates outstanding fees if payment plan limits changed.</p>
                </div>
              </div>
              <button onClick={() => setIsEditId(null)} className="text-slate-100 hover:text-white p-1">
                <X className="w-6 h-6" />
              </button>
            </div>

            <form onSubmit={handleEditSubmit} className="p-8 space-y-6 text-slate-800">
              
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-500 mb-2">Student Full Name</label>
                  <input type="text" required value={formName} onChange={(e) => setFormName(e.target.value)} className="w-full px-4 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500 text-slate-800 text-sm" />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-500 mb-2">Class Level</label>
                  <div className="relative" ref={editClassDropdownRef}>
                    <button
                      type="button"
                      onClick={() => setIsEditClassDropdownOpen(!isEditClassDropdownOpen)}
                      className="w-full px-4 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500 text-slate-800 text-sm font-semibold flex items-center justify-between cursor-pointer"
                    >
                      <span>{formGrade || "Select Class"}</span>
                      <ChevronDown className="w-4 h-4 text-slate-400" />
                    </button>
                    
                    {isEditClassDropdownOpen && (
                      <div className="absolute left-0 mt-1 w-full bg-white border border-slate-200 rounded-xl shadow-xl z-40 max-h-56 overflow-y-auto py-1 divide-y divide-slate-50">
                        {availableClasses.map((cl) => {
                          const isSelected = formGrade === cl;
                          return (
                            <button
                              key={cl}
                              type="button"
                              onClick={() => {
                                setFormGrade(cl);
                                setIsEditClassDropdownOpen(false);
                              }}
                              className={`w-full text-left px-4 py-2.5 hover:bg-slate-50 text-xs font-bold transition-all flex items-center justify-between cursor-pointer ${
                                isSelected ? "text-emerald-600 bg-emerald-50/20" : "text-slate-700"
                              }`}
                            >
                              <span>{cl}</span>
                              {isSelected && <Check className="w-3.5 h-3.5 text-emerald-600" />}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-500 mb-2">Assign Batch</label>
                  <div className="relative" ref={editBatchDropdownRef}>
                    <button
                      type="button"
                      onClick={() => setIsEditBatchDropdownOpen(!isEditBatchDropdownOpen)}
                      className="w-full px-4 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:bg-white text-slate-800 text-sm font-semibold flex items-center justify-between cursor-pointer"
                    >
                      <span>
                        {batches.find(b => b.id === formBatchId) 
                          ? `${batches.find(b => b.id === formBatchId)?.name} (${batches.find(b => b.id === formBatchId)?.targetClass || "General"})`
                          : "Unassigned"}
                      </span>
                      <ChevronDown className="w-4 h-4 text-slate-400" />
                    </button>
                    
                    {isEditBatchDropdownOpen && (
                      <div className="absolute left-0 mt-1 w-full bg-white border border-slate-200 rounded-xl shadow-xl z-40 max-h-56 overflow-y-auto py-1 divide-y divide-slate-50">
                        <button
                          type="button"
                          onClick={() => {
                            setFormBatchId("unassigned");
                            setIsEditBatchDropdownOpen(false);
                          }}
                          className={`w-full text-left px-4 py-2.5 hover:bg-slate-50 text-xs font-bold transition-all flex items-center justify-between cursor-pointer ${
                            formBatchId === "unassigned" || !formBatchId ? "text-emerald-600 bg-emerald-50/20" : "text-slate-700"
                          }`}
                        >
                          <span>Unassigned</span>
                          {(formBatchId === "unassigned" || !formBatchId) && <Check className="w-3.5 h-3.5 text-emerald-600" />}
                        </button>
                        {batches.filter((b) => {
                          const bTarget = b.targetClass || b.targetGrade;
                          if (!bTarget) return true;
                          return sanitizeGrade(bTarget) === sanitizeGrade(formGrade);
                        }).map((b) => {
                          const isSelected = formBatchId === b.id;
                          return (
                            <button
                              key={b.id}
                              type="button"
                              onClick={() => {
                                  setFormBatchId(b.id);
                                  setIsEditBatchDropdownOpen(false);
                              }}
                              className={`w-full text-left px-4 py-2.5 hover:bg-slate-50 text-xs font-bold transition-all flex items-center justify-between cursor-pointer ${
                                isSelected ? "text-emerald-600 bg-emerald-50/20" : "text-slate-700"
                              }`}
                            >
                              <span>{b.name} ({b.targetClass || "General"})</span>
                              {isSelected && <Check className="w-3.5 h-3.5 text-emerald-600" />}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-500 mb-2">School Name <span className="text-slate-400 font-normal">(Optional)</span></label>
                  <input type="text" value={formSchoolName} onChange={(e) => setFormSchoolName(e.target.value)} placeholder="e.g. St. Xavier's School" className="w-full px-4 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:outline-none text-slate-800 text-sm" />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-500 mb-2">Parent Name</label>
                  <input type="text" required value={formParentName} onChange={(e) => setFormParentName(e.target.value)} className="w-full px-4 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:outline-none text-slate-800 text-sm" />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-500 mb-2">Parent WhatsApp Mobile</label>
                  <input type="text" required value={formParentMobile} onChange={(e) => setFormParentMobile(e.target.value)} className="w-full px-4 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:outline-none text-slate-800 text-sm" />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-500 mb-2">Alternate Mobile</label>
                  <input type="text" value={formAlternateMobile} onChange={(e) => setFormAlternateMobile(e.target.value)} className="w-full px-4 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:outline-none text-slate-800 text-sm" />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-500 mb-2">Term Fees (INR)</label>
                  <input type="number" required value={formFeesAmount} onChange={(e) => setFormFeesAmount(Number(e.target.value))} className="w-full px-4 py-2 bg-slate-50 border rounded-xl text-slate-800 text-sm font-mono font-bold" />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-500 mb-2">Bill Split Installment Plan</label>
                  <div className="relative" ref={editPlanDropdownRef}>
                    <button
                      type="button"
                      onClick={() => setIsEditPlanDropdownOpen(!isEditPlanDropdownOpen)}
                      className="w-full px-4 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:bg-white text-slate-800 text-xs font-bold flex items-center justify-between cursor-pointer"
                    >
                      <span>
                        {formFeesPlan === "quarterly" ? "Quarterly Plan (4 splits)" : "Half-Yearly Plan (2 splits)"}
                      </span>
                      <ChevronDown className="w-4 h-4 text-slate-400" />
                    </button>

                    {isEditPlanDropdownOpen && (
                      <div className="absolute left-0 mt-1 w-full bg-white border border-slate-200 rounded-xl shadow-xl z-40 py-1 divide-y divide-slate-50">
                        <button
                          type="button"
                          onClick={() => {
                            setFormFeesPlan("quarterly");
                            setIsEditPlanDropdownOpen(false);
                          }}
                          className={`w-full text-left px-4 py-2.5 hover:bg-slate-50 text-xs font-bold transition-all flex items-center justify-between cursor-pointer ${
                            formFeesPlan === "quarterly" ? "text-emerald-600 bg-emerald-50/20" : "text-slate-700"
                          }`}
                        >
                          <span>Quarterly Plan (4 splits)</span>
                          {formFeesPlan === "quarterly" && <Check className="w-3.5 h-3.5 text-emerald-600" />}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setFormFeesPlan("half-yearly");
                            setIsEditPlanDropdownOpen(false);
                          }}
                          className={`w-full text-left px-4 py-2.5 hover:bg-slate-50 text-xs font-bold transition-all flex items-center justify-between cursor-pointer ${
                            formFeesPlan === "half-yearly" ? "text-emerald-600 bg-emerald-50/20" : "text-slate-700"
                          }`}
                        >
                          <span>Half-Yearly Plan (2 splits)</span>
                          {formFeesPlan === "half-yearly" && <Check className="w-3.5 h-3.5 text-emerald-600" />}
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {editError && (
                <div className="p-3 bg-rose-50 border-l-4 border-rose-500 rounded-lg text-rose-800 text-xs font-semibold">
                  {editError}
                </div>
              )}

              <div className="flex gap-3 pt-4 border-t">
                <button 
                  type="button" 
                  onClick={() => {
                    setDeleteConfirmId(isEditId);
                    setIsEditId(null);
                  }} 
                  className="px-4 bg-rose-50 border border-rose-200 text-rose-700 hover:bg-rose-100 py-3 rounded-xl font-bold text-sm cursor-pointer flex items-center justify-center gap-1.5 transition-all"
                  title="Delete Student"
                >
                  <Trash2 className="w-4 h-4" /> Delete
                </button>
                <button type="button" onClick={() => setIsEditId(null)} className="flex-1 bg-slate-100 py-3 rounded-xl font-bold text-sm text-slate-700 cursor-pointer">Cancel</button>
                <button type="submit" disabled={isSavingEdit} className="flex-1 bg-emerald-600 text-white hover:bg-emerald-700 py-3 rounded-xl font-bold text-sm cursor-pointer shadow-md disabled:opacity-50">{isSavingEdit ? "Saving..." : "Save Changes"}</button>
              </div>

            </form>
          </div>
        </div>
      )}

      {/* --- DETAIL PROFILE VIEW DIALOG --- */}
      {isViewId && activeViewStudent && (
        <div 
          className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-50 flex items-center justify-center p-4 select-none touch-none overscroll-none"
          onClick={(e) => {
            if (e.target === e.currentTarget) setIsViewId(null);
          }}
        >
          <div className="bg-white rounded-2xl shadow-2xl border border-emerald-100 w-full max-w-4xl max-h-[88vh] overflow-y-auto transform scale-100 transition-all animate-fade-in text-slate-800 overscroll-contain touch-auto select-text">
            
            <div className="bg-slate-900 text-white p-6 justify-between items-center flex sticky top-0 z-10 border-b border-slate-800">
              <div className="flex items-center gap-3">
                <div className="bg-emerald-600 text-white p-2.5 rounded-xl text-xl">🎓</div>
                <div>
                  <h3 className="font-display text-xl font-bold">{activeViewStudent.name}</h3>
                  <p className="text-xs text-slate-400">Tuitions profile folder • ID Card ID: {activeViewStudent.id}</p>
                </div>
              </div>
              <button onClick={() => { setIsViewId(null); setActivePayingInstId(null); setPaymentAmount(""); }} className="text-slate-400 hover:text-white p-1 rounded-lg">
                <X className="w-6 h-6" />
              </button>
            </div>

            <div className="p-8 grid grid-cols-1 lg:grid-cols-3 gap-8">
              
              {/* Column 1: Student Identity ID Card + Profile parameters */}
              <div className="space-y-6 lg:col-span-1">
                
                {/* Visual generated ID Card */}
                <div className="bg-emerald-gradient rounded-2xl p-5 text-white shadow-xl relative overflow-hidden flex flex-col justify-between h-72 border border-emerald-400">
                  <div className="absolute top-0 right-0 transform translate-x-4 -translate-y-4 w-28 h-28 bg-white/10 rounded-full blur-xl"></div>
                  
                  <div className="flex justify-between items-start">
                    <div>
                      <h4 className="font-logo font-black text-sm tracking-widest text-emerald-100 uppercase">ClasSetu</h4>
                      <p className="text-[9px] uppercase tracking-wider text-emerald-200">Tuitions ID Card</p>
                    </div>
                    <span className="bg-white/20 text-white font-mono text-[9px] px-2 py-0.5 rounded-full uppercase tracking-widest">
                      {activeViewStudent.status}
                    </span>
                  </div>

                  <div className="flex gap-3 items-center my-4">
                    <div className="w-12 h-12 bg-white text-emerald-800 rounded-xl font-black text-xl flex items-center justify-center border border-white/20 uppercase">
                      {activeViewStudent.name.charAt(0)}
                    </div>
                    <div>
                      <h5 className="font-bold text-base leading-tight">{activeViewStudent.name}</h5>
                      <p className="text-[11px] text-emerald-100 font-medium mt-0.5">{activeViewStudent.gradeLevel || activeViewStudent.grade}</p>
                    </div>
                  </div>

                  <div className="border-t border-white/10 pt-3 flex justify-between items-end">
                    <div>
                      <p className="text-[8px] text-emerald-200 uppercase tracking-widest">ID Card ID</p>
                      <p className="font-mono text-xs font-bold leading-none mt-1">{activeViewStudent.id}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => studentQrDataUrl && setIsQrModalOpen(true)}
                      title="Click to enlarge scannable QR code"
                      className="bg-white p-1.5 rounded-lg shadow-md hover:scale-105 transition-transform cursor-pointer focus:outline-none focus:ring-2 focus:ring-white/80"
                    >
                      {studentQrDataUrl ? (
                        <img
                          src={studentQrDataUrl}
                          alt={`QR code for ${activeViewStudent.name}`}
                          className="w-16 h-16 block"
                        />
                      ) : (
                        <div className="w-16 h-16 flex items-center justify-center">
                          <QrCode className="w-8 h-8 text-slate-400 animate-pulse" />
                        </div>
                      )}
                    </button>
                  </div>
                </div>

                {/* QR Actions */}
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => studentQrDataUrl && setIsQrModalOpen(true)}
                    disabled={!studentQrDataUrl}
                    className="bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 py-2.5 px-3 rounded-xl font-bold text-xs cursor-pointer flex items-center justify-center gap-1.5 transition-all disabled:opacity-50"
                  >
                    <Maximize2 className="w-3.5 h-3.5" /> View Large QR
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDownloadStudentQr(activeViewStudent)}
                    disabled={!studentQrDataUrl || qrDownloading}
                    className="bg-emerald-600 hover:bg-emerald-700 text-white py-2.5 px-3 rounded-xl font-bold text-xs cursor-pointer flex items-center justify-center gap-1.5 transition-all shadow-sm disabled:opacity-50"
                  >
                    <ArrowDownToLine className="w-3.5 h-3.5" /> {qrDownloading ? "Saving..." : "Download QR"}
                  </button>
                </div>

                {/* Profile detail list */}
                <div className="bg-slate-50 p-5 rounded-2xl border border-slate-100 space-y-4 text-xs">
                  <h4 className="font-bold uppercase tracking-wider text-slate-400 text-[10px]">Academic parameters</h4>
                  <div>
                    <p className="text-slate-400">School details</p>
                    <p className="font-semibold text-slate-700 mt-0.5">{activeViewStudent.schoolName || "Not provided"}</p>
                    {activeViewStudent.schoolTiming && (
                      <p className="text-slate-500 italic mt-0.5">Hours: {activeViewStudent.schoolTiming}</p>
                    )}
                  </div>
                  {activeViewStudent.preferredTuitionTiming && (
                    <div>
                      <p className="text-slate-400">Preferred timing requirements</p>
                      <p className="font-semibold text-slate-700 mt-0.5">{activeViewStudent.preferredTuitionTiming}</p>
                      {activeViewStudent.reasonForPreferredTiming && (
                        <p className="text-slate-500 italic mt-0.5">"{activeViewStudent.reasonForPreferredTiming}"</p>
                      )}
                    </div>
                  )}
                  <div>
                    <p className="text-slate-400">Registration details</p>
                    <p className="font-semibold text-slate-700 mt-0.5">Admission: {activeViewStudent.admissionDate}</p>
                    <p className="text-slate-500 text-[11px] mt-0.5">Fees: ₹{(Number(activeViewStudent.totalFee ?? activeViewStudent.totalFees ?? activeViewStudent.feesAmount ?? 0) || 0).toLocaleString()} ({String(activeViewStudent.paymentTerms || activeViewStudent.feesPlan || "quarterly").toUpperCase()})</p>
                  </div>
                </div>

                {/* Transfer / Release Section */}
                <div className="pt-2 pb-1 space-y-2">
                  <div className="bg-indigo-50/50 border border-indigo-100/60 rounded-2xl p-4 text-xs space-y-1.5">
                    <p className="font-bold text-indigo-900 flex items-center gap-1.5">
                      <span>🔄</span> Student Transfer Protocol
                    </p>
                    <p className="text-slate-600 leading-relaxed">
                      To transfer this student to another institute, share their <strong className="text-indigo-800">Unique Code</strong> ({activeViewStudent.id}). They can initiate a transfer request from their dashboard, which you can approve in your transfer requests center.
                    </p>
                  </div>
                </div>

                <button 
                  type="button" 
                  onClick={() => {
                    setDeleteConfirmId(activeViewStudent.id);
                    setIsViewId(null);
                  }} 
                  className="w-full bg-rose-50 border border-rose-200 text-rose-700 hover:bg-rose-100 py-3 rounded-2xl font-bold text-xs cursor-pointer flex items-center justify-center gap-2 transition-all shadow-sm"
                >
                  <Trash2 className="w-4 h-4" /> Erase Student Folder (Delete)
                </button>

              </div>

              {/* Column 2 & 3: Fees installments Table & Attendance record feeds */}
              <div className="lg:col-span-2 space-y-6">
                
                {/* Block A: Fees Status cards */}
                <div className="border border-slate-100 rounded-2xl p-6 bg-white shadow-sm space-y-4">
                  <div className="flex justify-between items-center">
                    <h4 className="font-display font-bold text-sm text-slate-800 flex items-center gap-2">
                      <DollarSign className="w-5 h-5 text-emerald-600" /> Fee Installments & Billing Splits
                    </h4>
                    <span className="text-xs bg-emerald-50 py-1 px-2.5 rounded-lg font-bold text-emerald-800 border border-emerald-100">
                      Plan: {String(activeViewStudent.paymentTerms || activeViewStudent.feesPlan || "quarterly").toUpperCase()}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {activeViewInstallments.map((inst) => {
                      const isPaid = inst.status === "Paid";
                      const isPartial = inst.status === "Partially Paid";
                      const isUnpaid = inst.status === "Unpaid";
                      const outstanding = Math.max(0, inst.amount - inst.paidAmount);
                      const pct = inst.amount > 0 ? Math.min(100, Math.round((inst.paidAmount / inst.amount) * 100)) : 0;

                      return (
                        <div key={inst.id} className={`p-4 rounded-2xl border transition-all ${
                          isPaid ? "bg-emerald-50/30 border-emerald-100" :
                          isPartial ? "bg-amber-50/30 border-amber-100" : "bg-slate-50 border-slate-200"
                        }`}>
                          <div className="flex justify-between items-start mb-2">
                            <div>
                              <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest block">Installment #{inst.installmentNumber}</span>
                              <span className="text-base font-extrabold text-slate-800 font-mono">₹{(inst.amount ?? 0).toLocaleString()}</span>
                            </div>
                            <span className={`py-0.5 px-2.5 rounded text-[9px] font-black uppercase tracking-wider ${
                              isPaid ? "bg-emerald-100 text-emerald-805 text-emerald-850" :
                              isPartial ? "bg-amber-100 text-amber-855 text-amber-850" : "bg-slate-200 text-slate-600"
                            }`}>
                              {inst.status}
                            </span>
                          </div>

                          {/* Progress bar */}
                          <div className="w-full bg-slate-200 h-1.5 rounded-full overflow-hidden mb-3">
                            <div 
                              className={`h-full rounded-full transition-all duration-300 ${isPaid ? "bg-emerald-500" : isPartial ? "bg-amber-500" : "bg-slate-400"}`}
                              style={{ width: `${pct}%` }}
                            ></div>
                          </div>

                          <div className="flex justify-between items-center text-xs font-semibold text-slate-500 mb-4">
                            <span>Paid: <strong className="text-slate-800">₹{(inst.paidAmount ?? 0).toLocaleString()}</strong></span>
                            <span>Due: <strong className="text-rose-600">₹{(outstanding ?? 0).toLocaleString()}</strong></span>
                          </div>

                          <div className="border-t border-dashed border-slate-200 pt-3 flex flex-col sm:flex-row gap-2 justify-between items-start sm:items-center text-xs">
                            <span className="text-[11px] font-medium text-slate-400">Due: {inst.dueDate}</span>
                            
                            <div className="w-full sm:w-auto">
                              {!isPaid ? (
                                activePayingInstId === inst.id ? (
                                  <div className="flex flex-col gap-2 p-2 bg-white rounded-xl border border-slate-200 shadow-sm mt-1">
                                    <div className="flex items-center gap-1.5">
                                      <input 
                                        type="number"
                                        placeholder="Amount"
                                        value={paymentAmount}
                                        onChange={(e) => setPaymentAmount(e.target.value)}
                                        className="w-18 px-2 py-1 bg-slate-50 border border-slate-200 text-xs text-slate-800 rounded-lg font-mono font-bold"
                                      />
                                      <select 
                                        id={`pay-mode-profile-${inst.id}`}
                                        className="text-[10px] p-1 bg-slate-50 border border-slate-200 text-slate-700 font-bold rounded-lg focus:outline-none"
                                      >
                                        <option value="Cash">Cash</option>
                                        <option value="Bank/Online">Bank/Online</option>
                                      </select>
                                    </div>
                                    <div className="flex gap-1.5 justify-end">
                                      <button 
                                        onClick={async () => {
                                          if (isSubscribed === false) {
                                            onSubscriptionBlocked?.();
                                            return;
                                          }
                                          const selectEl = document.getElementById(`pay-mode-profile-${inst.id}`) as HTMLSelectElement;
                                          const mode = selectEl?.value || "Cash";
                                          const amt = Number(paymentAmount);
                                          if (isNaN(amt) || amt <= 0) return;
                                          await onPayInstallment(inst.id, amt); 
                                          localStorage.setItem(`paymode-${inst.id}`, mode);
                                          setActivePayingInstId(null);
                                          setPaymentAmount("");
                                        }} 
                                        className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold p-1 rounded-lg px-2.5 text-[10px]"
                                      >
                                        ✓ Save
                                      </button>
                                      <button onClick={() => setActivePayingInstId(null)} className="text-slate-400 font-bold p-1 rounded-lg px-2 hover:bg-slate-100 text-[10px]">✕</button>
                                    </div>
                                  </div>
                                ) : (
                                  <button 
                                    onClick={() => { setActivePayingInstId(inst.id); setPaymentAmount(outstanding.toString()); }}
                                    className="p-1 px-3 bg-slate-900 border border-slate-800 text-white font-bold rounded-lg hover:bg-slate-800 transition-all cursor-pointer text-[11px]"
                                  >
                                    Log Pay
                                  </button>
                                )
                              ) : (
                                <div className="text-right">
                                  <span className="text-emerald-700 font-bold text-[10px] block">
                                    {(localStorage.getItem(`paymode-${inst.id}`) || "Cash") === "Cash" ? "💵 Cash" : "📱 Bank/Online"}
                                  </span>
                                  <span className="text-slate-400 font-semibold text-[9px] block">Cleared {inst.paymentDate}</span>
                                </div>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Block B: Attendance calendar feeds */}
                <div className="border border-slate-100 rounded-2xl p-6 bg-white shadow-sm space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-50 pb-3">
                    <h4 className="font-display font-bold text-sm text-slate-800 flex items-center gap-2">
                      <FileCheck2 className="w-5 h-5 text-emerald-600" /> Attendance logs audit trail
                    </h4>
                    <button
                      type="button"
                      onClick={handleExportAttendanceCSV}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-xs font-bold rounded-xl border border-emerald-100 transition-colors cursor-pointer"
                    >
                      <FileSpreadsheet className="w-4 h-4 text-emerald-650" /> Export to Excel
                    </button>
                  </div>

                  {activeViewAttendance.length === 0 ? (
                    <p className="text-xs text-slate-400 py-4 italic">No attendance marked yet for this tuition student.</p>
                  ) : (
                    <div className="grid grid-cols-2 md:grid-cols-3 gap-2">
                      {activeViewAttendance.map((rec, idx) => {
                        const isPresent = rec.status === "Present";
                        const isLate = rec.status === "Late";
                        return (
                          <div key={`${rec.date}-${idx}`} className={`p-3 rounded-xl border flex items-center justify-between text-xs font-semibold ${
                            isPresent 
                              ? "bg-emerald-50/50 text-emerald-800 border-emerald-100" 
                              : isLate
                              ? "bg-amber-50/50 text-amber-800 border-amber-100"
                              : "bg-rose-50 text-rose-800 border-rose-100"
                          }`}>
                            <span className="font-mono">{rec.date}</span>
                            <span className={`text-[10px] uppercase font-black px-1.5 py-0.5 rounded ${
                              isPresent ? "bg-emerald-200 text-emerald-800" : isLate ? "bg-amber-200 text-amber-850" : "bg-rose-200 text-rose-800"
                            }`}>{rec.status}</span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

              </div>
            </div>
            
          </div>
        </div>
      )}

      {deleteConfirmId && (() => {
        const studentToDelete = students.find(s => s.id === deleteConfirmId);
        if (!studentToDelete) return null;
        return (
          <div 
            className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-50 flex items-center justify-center p-4 select-none touch-none overscroll-none"
            onClick={(e) => {
              if (e.target === e.currentTarget) setDeleteConfirmId(null);
            }}
          >
            <div className="bg-white rounded-2xl shadow-2xl border border-rose-100 w-full max-w-md overflow-hidden transform scale-100 transition-all animate-fade-in text-center p-6 space-y-4 touch-auto select-text">
              <div className="mx-auto w-12 h-12 bg-rose-50 text-rose-600 rounded-full flex items-center justify-center">
                <AlertTriangle className="w-6 h-6 text-rose-600 animate-bounce" />
              </div>
              <div>
                <h3 className="font-display text-lg font-bold text-slate-800">Remove Student?</h3>
                <p className="text-slate-500 text-xs mt-1 leading-relaxed">
                  Are you sure you want to remove <strong className="text-slate-800">{studentToDelete.name}</strong> from your active institute lists?
                </p>
                <div className="text-rose-600 text-[11px] bg-rose-50/75 p-3 rounded-xl mt-3 font-semibold space-y-1 text-left border border-rose-100">
                  <p>• The student will be hidden from dashboards, attendance, fees, and batch lists.</p>
                  <p>• Their transfer code and history remain archived for future Student Transfer lookup.</p>
                </div>
              </div>
              <div className="flex gap-3 pt-2">
                <button 
                  onClick={() => setDeleteConfirmId(null)} 
                  className="flex-1 py-2.5 bg-slate-100 text-slate-700 font-bold rounded-xl text-xs cursor-pointer hover:bg-slate-200 transition-all"
                >
                  Cancel
                </button>
                <button 
                  onClick={async () => {
                    if (isSubscribed === false) {
                      onSubscriptionBlocked?.();
                      return;
                    }
                    await onDeleteStudent(deleteConfirmId);
                    setDeleteConfirmId(null);
                  }} 
                  className="flex-1 py-2.5 bg-rose-600 text-white font-bold rounded-xl text-xs cursor-pointer hover:bg-rose-700 transition-all shadow-md shadow-rose-200"
                >
                  Remove Student
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Secure Student Transfer Handshake Preview Dialog */}
      {isTransferModalOpen && (
        <div 
          className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-50 flex items-center justify-center p-4 select-none touch-none overscroll-none"
          onClick={(e) => {
            if (e.target === e.currentTarget) setIsTransferModalOpen(false);
          }}
        >
          <div className="bg-white rounded-3xl shadow-2xl border border-indigo-100 w-full max-w-lg overflow-hidden transform scale-100 transition-all animate-fade-in flex flex-col max-h-[88vh] overscroll-contain touch-auto select-text">
            {/* Header */}
            <div className="bg-indigo-600 text-white p-6 flex justify-between items-center shrink-0">
              <div className="flex items-center gap-2">
                <RefreshCw className="w-5 h-5 animate-spin" style={{ animationDuration: '3s' }} />
                <h3 className="font-display font-bold text-lg">Secure Student Transfer Protocol</h3>
              </div>
              <button 
                onClick={() => setIsTransferModalOpen(false)}
                className="text-white/80 hover:text-white p-1 bg-white/10 hover:bg-white/25 rounded-lg transition-all cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Content Area */}
            <div className="p-6 overflow-y-auto space-y-4">
              {transferSubmitSuccess ? (
                <div className="bg-emerald-50 border border-emerald-100 text-emerald-850 p-6 rounded-2xl text-center space-y-3 animate-fade-in">
                  <div className="w-12 h-12 bg-emerald-100 text-emerald-600 rounded-full flex items-center justify-center mx-auto">
                    <CheckCircle2 className="w-6 h-6" />
                  </div>
                  <h4 className="font-bold text-base">Transfer Confirmed!</h4>
                  <p className="text-xs leading-relaxed">{transferSubmitSuccess}</p>
                </div>
              ) : !transferPreviewStudent ? (
                /* Form for Unique Code */
                <form onSubmit={handleFetchTransferPreview} className="space-y-4">
                  <p className="text-xs text-slate-500 leading-relaxed">
                    Enter the student's Unique Admission Code. If the student was archived during a prior session reset, they can be enrolled directly without a PIN. For active students, a transfer request will be sent to the current institute.
                  </p>
                  
                  {transferPreviewError && (
                    <div className="bg-rose-50 border border-rose-100 text-rose-750 p-3.5 rounded-xl text-xs font-semibold">
                      {transferPreviewError}
                    </div>
                  )}

                  <div className="space-y-3">
                    <div>
                      <label className="block text-xs font-bold text-slate-650 mb-1">Student Unique Code *</label>
                      <input
                        type="text"
                        value={transferCode}
                        onChange={(e) => setTransferCode(e.target.value.toUpperCase())}
                        placeholder="e.g. STD-XXXXXX"
                        className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 outline-none uppercase font-mono font-bold"
                        required
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={transferPreviewLoading}
                    className="w-full bg-indigo-600 hover:bg-indigo-700 disabled:bg-indigo-300 text-white font-semibold py-3 px-4 rounded-xl text-xs transition-colors cursor-pointer flex items-center justify-center gap-2 mt-2 shadow-md hover:shadow-indigo-100"
                  >
                    {transferPreviewLoading ? (
                      <>
                        <RefreshCw className="w-4 h-4 animate-spin" /> Verifying Credentials...
                      </>
                    ) : (
                      <>
                        <Search className="w-4 h-4" /> Fetch &amp; Preview Student Profile
                      </>
                    )}
                  </button>
                </form>
              ) : (
                /* Minimal Non-Sensitive Preview Screen */
                <div className="space-y-5 animate-fade-in">
                  {transferPreviewStudent.isOwnedByCurrentInstitute && (
                    <div className="bg-amber-50 border border-amber-200 p-4 rounded-2xl text-xs text-amber-850 font-semibold">
                      This student is already enrolled in your institute.
                    </div>
                  )}

                  <div className="flex items-center gap-4 bg-indigo-50/50 p-4 rounded-2xl border border-indigo-100/40">
                    <div className="w-12 h-12 bg-indigo-600 text-white rounded-full flex items-center justify-center font-display text-lg font-bold shadow-md">
                      {transferPreviewStudent.name?.split(" ").map((n: string) => n[0]).join("").slice(0, 2).toUpperCase() || "ST"}
                    </div>
                    <div>
                      <h4 className="font-display font-bold text-slate-800 text-base">{transferPreviewStudent.name}</h4>
                      <p className="text-[11px] font-mono text-slate-500 font-semibold">{transferPreviewStudent.serialNo || transferPreviewStudent.id}</p>
                    </div>
                    {transferPreviewStudent.grade && (
                      <span className="ml-auto bg-indigo-100 text-indigo-850 text-[10px] font-bold px-2.5 py-1 rounded-full border border-indigo-150">
                        {transferPreviewStudent.grade}
                      </span>
                    )}
                  </div>

                  <div className="bg-slate-50 p-4 rounded-xl border border-slate-100 text-xs space-y-1">
                    <p className="text-slate-400 text-[10px] uppercase font-bold tracking-wider">Current Institute</p>
                    <p className="font-bold text-slate-700">{transferPreviewStudent.currentInstituteName}</p>
                  </div>

                  <div className="text-[11px] text-slate-500 leading-relaxed bg-indigo-50/30 p-3 rounded-xl border border-indigo-100/40">
                    For student privacy, contact and fee details are hidden until the current institute approves this transfer request.
                  </div>

                  {transferPreviewError && (
                    <div className="bg-rose-50 border border-rose-100 text-rose-750 p-3 rounded-xl text-xs font-semibold">
                      {transferPreviewError}
                    </div>
                  )}

                  <div className="flex gap-3 pt-2">
                    <button
                      type="button"
                      onClick={() => {
                        setTransferPreviewStudent(null);
                        setConsentChecked(false);
                      }}
                      className="flex-1 py-3 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl text-xs transition-colors cursor-pointer text-center"
                    >
                      Cancel / Go Back
                    </button>
                    <button
                      type="button"
                      onClick={handleConfirmTransfer}
                      disabled={transferPreviewLoading || transferPreviewStudent.isOwnedByCurrentInstitute}
                      className="flex-1 py-3 bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-200 disabled:text-slate-400 text-white font-bold rounded-xl text-xs transition-colors cursor-pointer flex items-center justify-center gap-1.5 shadow-md hover:shadow-indigo-100 disabled:cursor-not-allowed"
                    >
                      {transferPreviewLoading ? (
                        <>
                          <RefreshCw className="w-3.5 h-3.5 animate-spin" /> Processing...
                        </>
                      ) : (
                        <>
                          <Send className="w-3.5 h-3.5" /> Submit Transfer Request
                        </>
                      )}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Enlarged Scannable Student QR Modal */}
      {isQrModalOpen && activeViewStudent && studentQrDataUrl && (
        <div
          className="fixed inset-0 z-[60] bg-slate-900/75 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setIsQrModalOpen(false);
          }}
        >
          <div className="bg-white rounded-3xl shadow-2xl border border-emerald-100 w-full max-w-sm overflow-hidden animate-fade-in">
            <div className="bg-emerald-gradient px-6 py-4 text-white flex justify-between items-center">
              <div>
                <h4 className="font-display font-bold text-base leading-tight">{activeViewStudent.name}</h4>
                <p className="text-[11px] text-emerald-100 font-mono mt-0.5">{activeViewStudent.id}</p>
              </div>
              <button
                type="button"
                onClick={() => setIsQrModalOpen(false)}
                className="text-white/80 hover:text-white p-1 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 flex flex-col items-center space-y-4">
              <div className="bg-white p-3 rounded-2xl border-2 border-emerald-100 shadow-inner">
                <img
                  src={studentQrDataUrl}
                  alt={`Unique QR code for ${activeViewStudent.name}`}
                  className="w-60 h-60 block"
                />
              </div>
              <div className="text-center space-y-1">
                <p className="text-xs font-bold text-slate-700">{activeViewStudent.gradeLevel || activeViewStudent.grade}</p>
                <p className="text-[11px] text-slate-500">
                  Contains only Student ID &amp; Institute ID (no personal phone or fee data).
                </p>
              </div>
              <button
                type="button"
                onClick={() => handleDownloadStudentQr(activeViewStudent)}
                disabled={qrDownloading}
                className="w-full bg-emerald-600 hover:bg-emerald-700 text-white py-3 rounded-xl font-bold text-xs cursor-pointer flex items-center justify-center gap-2 transition-all shadow-sm disabled:opacity-50"
              >
                <ArrowDownToLine className="w-4 h-4" />
                {qrDownloading ? "Generating PNG..." : "Download QR Card (PNG)"}
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
