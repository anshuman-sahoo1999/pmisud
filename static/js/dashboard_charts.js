/**
 * Dashboard Analytical Charts Module
 * 1. Doughnut Chart: Physical Progress Monitoring (driven by process flow status weightages)
 * 2. Pie Chart: Process Status-wise Phase Coverage (shows how many projects are in which phase)
 */

let progressDoughnutChart = null;
let statusCoveragePieChart = null;

function renderDashboardCharts(stats) {
  if (!window.Chart) {
    console.warn('Chart.js not loaded');
    return;
  }

  renderProgressDoughnut(stats);
  renderStatusCoveragePie(stats);
}

// ----------------- 1. DOUGHNUT CHART: PROGRESS MONITORING -----------------

function renderProgressDoughnut(stats) {
  const canvas = document.getElementById('progressDoughnutCanvas');
  if (!canvas) return;

  const ctx = canvas.getContext('2d');
  const avgPct = stats.overall_progress_pct !== undefined ? stats.overall_progress_pct : 0;
  const breakdown = stats.progress_breakdown || { completed: 0, advanced: 0, mid_stage: 0, early_stage: 0, not_started: 0 };

  // Update center percentage label
  const centerTextEl = document.getElementById('doughnutCenterValue');
  if (centerTextEl) {
    centerTextEl.innerText = `${avgPct}%`;
  }

  const dataValues = [
    breakdown.completed,
    breakdown.advanced,
    breakdown.mid_stage,
    breakdown.early_stage,
    breakdown.not_started
  ];

  const labels = [
    `Completed (100% wt): ${breakdown.completed}`,
    `Advanced Phase (70-99% wt): ${breakdown.advanced}`,
    `Mid-Stage Execution (30-69% wt): ${breakdown.mid_stage}`,
    `Early Initiation (1-29% wt): ${breakdown.early_stage}`,
    `Not Started (0% wt): ${breakdown.not_started}`
  ];

  const colors = [
    '#10b981', // Green for completed
    '#0284c7', // Cyan/Sky for advanced
    '#2563eb', // Blue for mid-stage
    '#f59e0b', // Amber for early
    '#94a3b8'  // Gray for not started
  ];

  // If no projects
  const total = stats.total_projects || 0;
  const chartData = total === 0 ? [1] : dataValues;
  const chartColors = total === 0 ? ['#e2e8f0'] : colors;
  const chartLabels = total === 0 ? ['No projects recorded'] : labels;

  if (progressDoughnutChart) {
    progressDoughnutChart.data.labels = chartLabels;
    progressDoughnutChart.data.datasets[0].data = chartData;
    progressDoughnutChart.data.datasets[0].backgroundColor = chartColors;
    progressDoughnutChart.update();
    return;
  }

  progressDoughnutChart = new Chart(ctx, {
    type: 'doughnut',
    data: {
      labels: chartLabels,
      datasets: [{
        data: chartData,
        backgroundColor: chartColors,
        borderWidth: 2,
        borderColor: '#ffffff',
        hoverOffset: 4
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      cutout: '72%',
      plugins: {
        legend: {
          position: 'right',
          labels: {
            boxWidth: 10,
            padding: 8,
            font: {
              size: 11,
              family: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif'
            },
            color: '#334155'
          }
        },
        tooltip: {
          enabled: total > 0,
          callbacks: {
            label: function(context) {
              const val = context.raw || 0;
              const pct = total > 0 ? Math.round((val / total) * 100) : 0;
              return ` ${context.label}: ${val} Projects (${pct}%)`;
            }
          }
        }
      }
    }
  });
}

// ----------------- 2. PIE CHART: PROCESS STATUS WISE COVERAGE -----------------

function renderStatusCoveragePie(stats) {
  const canvas = document.getElementById('statusCoveragePieCanvas');
  if (!canvas) return;

  const ctx = canvas.getContext('2d');
  const phaseList = stats.phase_distribution || [];
  const total = stats.total_projects || 0;

  let labels = [];
  let dataValues = [];
  let colors = [];

  const defaultPalette = [
    '#2563eb', '#10b981', '#0284c7', '#f59e0b', '#8b5cf6',
    '#ec4899', '#14b8a6', '#f97316', '#64748b', '#ef4444'
  ];

  if (phaseList.length === 0 || total === 0) {
    labels = ['No Projects'];
    dataValues = [1];
    colors = ['#e2e8f0'];
  } else {
    // Top phases (up to 8, rest grouped as 'Other Phases' if many)
    const topPhases = phaseList.slice(0, 7);
    const otherPhases = phaseList.slice(7);

    topPhases.forEach((p, idx) => {
      labels.push(`${p.name} (${p.count})`);
      dataValues.push(p.count);
      colors.push(defaultPalette[idx % defaultPalette.length]);
    });

    if (otherPhases.length > 0) {
      const otherCount = otherPhases.reduce((acc, cur) => acc + cur.count, 0);
      labels.push(`Other Phases (${otherCount})`);
      dataValues.push(otherCount);
      colors.push('#94a3b8');
    }
  }

  if (statusCoveragePieChart) {
    statusCoveragePieChart.data.labels = labels;
    statusCoveragePieChart.data.datasets[0].data = dataValues;
    statusCoveragePieChart.data.datasets[0].backgroundColor = colors;
    statusCoveragePieChart.update();
    return;
  }

  statusCoveragePieChart = new Chart(ctx, {
    type: 'pie',
    data: {
      labels: labels,
      datasets: [{
        data: dataValues,
        backgroundColor: colors,
        borderWidth: 2,
        borderColor: '#ffffff',
        hoverOffset: 4
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: {
          position: 'right',
          labels: {
            boxWidth: 10,
            padding: 8,
            font: {
              size: 11,
              family: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif'
            },
            color: '#334155'
          }
        },
        tooltip: {
          enabled: total > 0,
          callbacks: {
            label: function(context) {
              const val = context.raw || 0;
              const pct = total > 0 ? Math.round((val / total) * 100) : 0;
              return ` ${context.label}: ${val} Projects (${pct}%)`;
            }
          }
        }
      }
    }
  });
}

// ----------------- 3. HORIZONTAL BAR CHART: PROJECTS BY DISTRICT -----------------

let districtBarChart = null;

function renderDistrictBarChart(districtList) {
  const canvas = document.getElementById('districtBarChartCanvas');
  if (!canvas || !window.Chart) return;

  const ctx = canvas.getContext('2d');
  const hasData = districtList && districtList.length > 0;
  const labels = hasData ? districtList.map(d => d.district) : ['No Projects Recorded'];
  const dataValues = hasData ? districtList.map(d => d.count) : [0];
  const maxVal = Math.max(...dataValues, 5);
  const scaleMax = Math.ceil(maxVal / 5) * 5 + (hasData ? 3 : 0);

  if (districtBarChart) {
    districtBarChart.data.labels = labels;
    districtBarChart.data.datasets[0].data = dataValues;
    districtBarChart.options.scales.x.max = scaleMax;
    districtBarChart.update();
    return;
  }

  // Draw values at end of each bar
  const barValueLabelsPlugin = {
    id: 'barValueLabels',
    afterDatasetsDraw(chart) {
      const { ctx } = chart;
      chart.data.datasets.forEach((dataset, i) => {
        const meta = chart.getDatasetMeta(i);
        meta.data.forEach((bar, index) => {
          const val = dataset.data[index];
          if (val > 0) {
            ctx.save();
            ctx.fillStyle = '#0f172a';
            ctx.font = 'bold 11px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
            ctx.textAlign = 'left';
            ctx.textBaseline = 'middle';
            ctx.fillText(val, bar.x + 5, bar.y);
            ctx.restore();
          }
        });
      });
    }
  };

  districtBarChart = new Chart(ctx, {
    type: 'bar',
    data: {
      labels: labels,
      datasets: [{
        label: 'Projects',
        data: dataValues,
        backgroundColor: '#2563eb',
        hoverBackgroundColor: '#1d4ed8',
        borderRadius: 3,
        barThickness: 12,
        borderSkipped: false
      }]
    },
    options: {
      indexAxis: 'y',
      responsive: true,
      maintainAspectRatio: false,
      layout: {
        padding: { right: 28, top: 4, bottom: 2, left: 0 }
      },
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            label: function(context) {
              return ` ${context.raw} Projects`;
            }
          }
        }
      },
      scales: {
        x: {
          min: 0,
          max: scaleMax,
          ticks: {
            stepSize: 5,
            color: '#64748b',
            font: { size: 10 }
          },
          grid: {
            color: '#f1f5f9',
            drawBorder: false
          },
          title: {
            display: true,
            text: 'No. of Projects',
            color: '#64748b',
            font: { size: 10, weight: '600' },
            padding: { top: 2, bottom: 0 }
          }
        },
        y: {
          ticks: {
            color: '#1e293b',
            font: { size: 11, weight: '600' }
          },
          grid: {
            display: false,
            drawBorder: false
          }
        }
      }
    },
    plugins: [barValueLabelsPlugin]
  });
}

// ----------------- 4. RADIAL PROGRESS GAUGE (SEMI-CIRCULAR) -----------------

let progressGaugeChart = null;

function renderProgressGauge(gaugeData) {
  const canvas = document.getElementById('progressGaugeCanvas');
  if (!canvas || !window.Chart) return;

  if (!gaugeData) {
    gaugeData = {
      average_progress_pct: 0,
      breakdown: { completed: 0, advanced: 0, mid_stage: 0, early_stage: 0, not_started: 0 }
    };
  }

  const avg = gaugeData.average_progress_pct || 0;
  const bd = gaugeData.breakdown || { completed: 0, advanced: 0, mid_stage: 0, early_stage: 0, not_started: 0 };

  // Update center text badge
  const centerEl = document.getElementById('gaugeProgressVal');
  if (centerEl) centerEl.innerText = `${avg}%`;

  // Update counts in legend
  const elC = document.getElementById('gaugeCntCompleted');
  if (elC) elC.innerText = bd.completed;
  const elA = document.getElementById('gaugeCntAdvanced');
  if (elA) elA.innerText = bd.advanced;
  const elM = document.getElementById('gaugeCntMid');
  if (elM) elM.innerText = bd.mid_stage;
  const elE = document.getElementById('gaugeCntEarly');
  if (elE) elE.innerText = bd.early_stage;
  const elN = document.getElementById('gaugeCntNotStarted');
  if (elN) elN.innerText = bd.not_started;

  const dataValues = [
    bd.completed,
    bd.advanced,
    bd.mid_stage,
    bd.early_stage,
    bd.not_started
  ];

  const colors = [
    '#10b981', // green (completed)
    '#0284c7', // blue (advanced)
    '#0ea5e9', // teal (mid)
    '#f59e0b', // amber (early)
    '#cbd5e1'  // gray (not started)
  ];

  const total = dataValues.reduce((a, b) => a + b, 0);
  const chartData = total === 0 ? [1] : dataValues;
  const chartColors = total === 0 ? ['#e2e8f0'] : colors;

  if (progressGaugeChart) {
    progressGaugeChart.data.datasets[0].data = chartData;
    progressGaugeChart.data.datasets[0].backgroundColor = chartColors;
    progressGaugeChart.update();
    return;
  }

  const ctx = canvas.getContext('2d');
  progressGaugeChart = new Chart(ctx, {
    type: 'doughnut',
    data: {
      labels: ['Completed', 'Advanced', 'Mid-Stage', 'Early Initiation', 'Not Started'],
      datasets: [{
        data: chartData,
        backgroundColor: chartColors,
        borderWidth: 2,
        borderColor: '#ffffff',
        cutout: '72%'
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      circumference: 180,
      rotation: -90,
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            label: function(context) {
              const val = context.raw || 0;
              const p = total > 0 ? Math.round((val / total) * 100) : 0;
              return ` ${context.label}: ${val} Projects (${p}%)`;
            }
          }
        }
      }
    }
  });
}

// ----------------- 5. PROGRESS TRACKING TIMELINE (TARGET VS ACTUAL S-CURVE) -----------------

let progressTrackingChart = null;

function renderProgressTrackingChart(timelineData) {
  const canvas = document.getElementById('progressTrackingChartCanvas');
  if (!canvas || !window.Chart) return;

  if (!timelineData || timelineData.length === 0) {
    timelineData = [
      { month: "Jan", target: 0.0, actual: 0.0 },
      { month: "Feb", target: 0.0, actual: 0.0 },
      { month: "Mar", target: 0.0, actual: 0.0 },
      { month: "Apr", target: 0.0, actual: 0.0 },
      { month: "May", target: 0.0, actual: 0.0 },
      { month: "Jun", target: 0.0, actual: 0.0 },
      { month: "Jul", target: 0.0, actual: 0.0 },
      { month: "Aug", target: 0.0, actual: 0.0 },
      { month: "Sep", target: 0.0, actual: 0.0 },
      { month: "Oct", target: 0.0, actual: 0.0 },
      { month: "Nov", target: 0.0, actual: 0.0 }
    ];
  }

  const labels = timelineData.map(d => d.month);
  const targetData = timelineData.map(d => d.target);
  const actualData = timelineData.map(d => d.actual);

  if (progressTrackingChart) {
    progressTrackingChart.data.labels = labels;
    progressTrackingChart.data.datasets[0].data = targetData;
    progressTrackingChart.data.datasets[1].data = actualData;
    progressTrackingChart.update();
    return;
  }

  const ctx = canvas.getContext('2d');
  
  // Create smooth subtle gradient for actual progress
  const gradient = ctx.createLinearGradient(0, 0, 0, 120);
  gradient.addColorStop(0, 'rgba(2, 132, 199, 0.22)');
  gradient.addColorStop(1, 'rgba(2, 132, 199, 0.01)');

  progressTrackingChart = new Chart(ctx, {
    type: 'line',
    data: {
      labels: labels,
      datasets: [
        {
          label: 'Target S-Curve (%)',
          data: targetData,
          borderColor: '#94a3b8',
          borderWidth: 1.8,
          borderDash: [4, 4],
          pointRadius: 2.5,
          pointBackgroundColor: '#94a3b8',
          fill: false,
          tension: 0.35
        },
        {
          label: 'Actual Progress (%)',
          data: actualData,
          borderColor: '#0284c7',
          borderWidth: 2.5,
          backgroundColor: gradient,
          fill: true,
          pointRadius: 3.5,
          pointBackgroundColor: '#0284c7',
          pointHoverRadius: 5.5,
          tension: 0.35
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: {
        mode: 'index',
        intersect: false
      },
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            label: function(context) {
              return ` ${context.dataset.label}: ${context.raw}%`;
            }
          }
        }
      },
      scales: {
        x: {
          ticks: {
            color: '#64748b',
            font: { size: 10, weight: '600' }
          },
          grid: {
            color: '#f1f5f9',
            drawBorder: false
          }
        },
        y: {
          min: 0,
          max: 100,
          ticks: {
            stepSize: 25,
            color: '#64748b',
            font: { size: 9.5 },
            callback: function(v) { return v + '%'; }
          },
          grid: {
            color: '#f1f5f9',
            drawBorder: false
          }
        }
      }
    }
  });
}

