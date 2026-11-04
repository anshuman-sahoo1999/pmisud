/**
 * Export Utility Module
 * Exports current PMIS registry table to Excel (.xlsx) and PDF (.pdf)
 */

function exportReportToExcel() {
  if (!allProjectsCache || allProjectsCache.length === 0) {
    showToast('No project data available to export', 'error');
    return;
  }

  showToast('Preparing Excel export...', 'info');

  try {
    const dataRows = allProjectsCache.map((p, idx) => ({
      "Sl. No": idx + 1,
      "Name of District": p.district,
      "Name of the ULB": p.ulb,
      "Name of the Project": p.project_name,
      "Type of the Project": p.project_type_name,
      "Current Status": p.current_status,
      "Timeline": p.timeline || 'N/A',
      "Remarks": p.remarks || '-'
    }));

    // Create a new worksheet
    const worksheet = XLSX.utils.json_to_sheet(dataRows);

    // Auto-fit column widths
    const colWidths = [
      { wch: 8 },  // Sl. No
      { wch: 18 }, // District
      { wch: 30 }, // ULB
      { wch: 45 }, // Project Name
      { wch: 28 }, // Project Type
      { wch: 32 }, // Current Status
      { wch: 24 }, // Timeline
      { wch: 40 }  // Remarks
    ];
    worksheet['!cols'] = colWidths;

    // Create workbook and append sheet
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "PMIS_Urban_Design");

    // Download file
    const dateStr = new Date().toISOString().slice(0, 10);
    const filename = `PMIS_Odisha_Urban_Design_${dateStr}.xlsx`;
    XLSX.writeFile(workbook, filename);

    showToast('Excel report downloaded successfully!', 'success');
  } catch (err) {
    console.error('Excel export error:', err);
    showToast('Error exporting to Excel: ' + err.message, 'error');
  }
}

function exportReportToPdf() {
  if (!allProjectsCache || allProjectsCache.length === 0) {
    showToast('No project data available to export', 'error');
    return;
  }

  showToast('Generating PDF report...', 'info');

  try {
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({
      orientation: 'landscape',
      unit: 'pt',
      format: 'a4'
    });

    const pageWidth = doc.internal.pageSize.getWidth();
    const dateStr = new Date().toLocaleString();

    // Document Header
    doc.setFillColor(11, 31, 58); // Primary navy
    doc.rect(0, 0, pageWidth, 54, 'F');

    doc.setTextColor(255, 255, 255);
    doc.setFontSize(14);
    doc.setFont('helvetica', 'bold');
    doc.text('HOUSING & URBAN DEVELOPMENT DEPARTMENT, GOVT. OF ODISHA', 30, 24);

    doc.setFontSize(10);
    doc.setFont('helvetica', 'normal');
    doc.text('Project Monitoring Information System (PMIS) - Urban Design Registry Report', 30, 42);

    doc.setFontSize(9);
    doc.text(`Generated on: ${dateStr}`, pageWidth - 30, 42, { align: 'right' });

    // Summary counts
    let active = 0, completed = 0, delayed = 0;
    allProjectsCache.forEach(p => {
      const cat = p.status_category;
      if (cat === 'COMPLETED') completed++;
      else if (cat === 'DELAYED' || cat === 'NOT_STARTED') delayed++;
      else active++;
    });

    doc.setTextColor(30, 41, 59);
    doc.setFontSize(10);
    doc.setFont('helvetica', 'bold');
    doc.text(`Report Summary: Total Projects: ${allProjectsCache.length}  |  Active: ${active}  |  Completed: ${completed}  |  Delayed / Not Started: ${delayed}`, 30, 75);

    // Prepare table data
    const tableColumns = [
      { header: 'Sl.', dataKey: 'sl' },
      { header: 'District', dataKey: 'district' },
      { header: 'ULB Name', dataKey: 'ulb' },
      { header: 'Name of the Project', dataKey: 'name' },
      { header: 'Project Type', dataKey: 'type' },
      { header: 'Current Status', dataKey: 'status' },
      { header: 'Timeline', dataKey: 'timeline' },
      { header: 'Remarks', dataKey: 'remarks' }
    ];

    const tableRows = allProjectsCache.map((p, idx) => ({
      sl: idx + 1,
      district: p.district,
      ulb: p.ulb,
      name: p.project_name,
      type: p.project_type_name,
      status: p.current_status,
      timeline: p.timeline || 'N/A',
      remarks: p.remarks || '-'
    }));

    doc.autoTable({
      columns: tableColumns,
      body: tableRows,
      startY: 90,
      margin: { left: 30, right: 30 },
      styles: {
        fontSize: 8.5,
        cellPadding: 5,
        overflow: 'linebreak',
        textColor: [30, 41, 59]
      },
      headStyles: {
        fillColor: [21, 45, 78],
        textColor: [255, 255, 255],
        fontSize: 8.5,
        fontStyle: 'bold'
      },
      alternateRowStyles: {
        fillColor: [248, 250, 252]
      },
      columnStyles: {
        0: { cellWidth: 28, halign: 'center' },
        1: { cellWidth: 65 },
        2: { cellWidth: 95 },
        3: { cellWidth: 160, fontStyle: 'bold' },
        4: { cellWidth: 100 },
        5: { cellWidth: 120 },
        6: { cellWidth: 80 },
        7: { cellWidth: 'auto' }
      },
      didDrawPage: function (data) {
        // Page footer
        const pageCount = doc.internal.getNumberOfPages();
        doc.setFontSize(8);
        doc.setTextColor(148, 163, 184);
        doc.text(
          `Page ${data.pageNumber} of ${pageCount} • Urban Design PMIS, Govt. of Odisha`,
          pageWidth / 2,
          doc.internal.pageSize.getHeight() - 15,
          { align: 'center' }
        );
      }
    });

    const fileDate = new Date().toISOString().slice(0, 10);
    doc.save(`PMIS_Odisha_Urban_Design_${fileDate}.pdf`);

    showToast('PDF report generated and downloaded successfully!', 'success');
  } catch (err) {
    console.error('PDF export error:', err);
    showToast('Error exporting to PDF: ' + err.message, 'error');
  }
}

